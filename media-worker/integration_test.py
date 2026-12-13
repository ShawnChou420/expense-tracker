"""Black-box integration checks for a throwaway local API + database only.
Run after V27 with local_store.py running and the continuous worker stopped.
"""
import concurrent.futures
import hashlib
import json
import os
import secrets
import signal
import subprocess
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

import psycopg

from storage import LocalStore
from worker import cleanup, expire, heartbeat, process_one, timeout


def send(method, url, body=None, headers=None, expect=200):
    if not url.startswith(("http://127.0.0.1:", "http://localhost:")):
        raise AssertionError("Local test only")
    try:
        response = urllib.request.urlopen(urllib.request.Request(url, data=body, method=method,
                                                                  headers=headers or {}), timeout=15)
    except urllib.error.HTTPError as failure:
        response = failure
    with response:
        data = response.read()
        if response.status != expect:
            path = urllib.parse.urlsplit(url).path.split("/")[1]
            raise AssertionError(f"{method} {path}: expected {expect}, received {response.status}")
        return data


def api(user, path, method="GET", data=None, expect=200):
    payload = json.dumps(data).encode() if data is not None else None
    headers = {"Content-Type": "application/json", "Authorization": "Bearer " + user}
    response = send(method, BASE + path, payload, headers, expect)
    return json.loads(response) if response else None


def seed(db, verified=True):
    member = str(uuid.uuid4())
    token = secrets.token_urlsafe(32)
    email = f"{member}@example.invalid"
    owner = db.execute("""
        INSERT INTO user_info(user_id, email, email_normalized, password_hash, email_verified_at)
        VALUES (%s,%s,%s,'disabled',CASE WHEN %s THEN now() END) RETURNING seq
        """, (member, email, email, verified)).fetchone()[0]
    db.execute("INSERT INTO auth_session(token_hash,user_seq,expires_at) VALUES (%s,%s,now()+interval '1 hour')",
               (hashlib.sha256(token.encode()).hexdigest(), owner))
    return owner, token


def upload(body, mime):
    return {"type": mime, "bytes": len(body), "clientId": str(uuid.uuid4())}


def fixture(folder, filename, args):
    output = folder / filename
    subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=24",
                    *args, str(output)], check=True, timeout=30)
    return output.read_bytes()


def checks(db, store, tmp):
    signal.signal(signal.SIGALRM, timeout)
    owner, user = seed(db)
    _, other = seed(db)
    _, unverified = seed(db, False)
    day = "/diaries/2026-12-10/media"
    photo = fixture(tmp, "image.jpg", ["-frames:v", "1"])
    video = fixture(tmp, "clip.mp4", ["-f", "lavfi", "-i", "sine=frequency=500", "-t", "1",
                                      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"])
    heartbeat(db, store)
    data = upload(photo, "image/jpeg")
    assert api(unverified, day, "POST", data, 403)["detail"] == "MEDIA_VERIFY"
    api(user, day, "POST", dict(data, type="image/gif"), 400)
    api(user, day, "POST", dict(data, bytes=15_000_001), 400)
    api(user, day, "POST", dict(data, type="video/mp4", bytes=100_000_001), 400)
    api(user, "/daily-journal/2026-12-10", "PUT", {"mood": "GREAT", "content": "Synthetic note"})
    stored = []
    for body, mime in ((photo, "image/jpeg"), (video, "video/mp4")):
        item = upload(body, mime)
        reservation = api(user, day, "POST", item)
        file_id, url = reservation["id"], reservation["uploadUrl"]
        assert file_id == api(user, day, "POST", item)["id"]
        assert api(user, day, "POST", dict(item, bytes=2), 409)["detail"] == "MEDIA_EXPIRED"
        assert not api(other, day)["items"]
        api(other, "/media/" + file_id + "/complete", "POST", {}, 404)
        api(other, "/media/" + file_id, "DELETE", expect=404)
        headers = {"Content-Type": mime, "If-None-Match": "*"}
        send("PUT", url, body[:-1], headers, 403)
        send("PUT", url, body, {"Content-Type": mime}, 403)
        send("PUT", url, body, headers)
        send("PUT", url, body, headers, 412)
        for _ in range(2):
            assert api(user, "/media/" + file_id + "/complete", "POST", {})["status"] == "processing"
        api(user, "/media/" + file_id + "/url", expect=404)
        assert process_one(db, store)
        assert not process_one(db, store)
        assert api(user, "/media/" + file_id + "/complete", "POST", {})["status"] == "ready"
        api(other, "/media/" + file_id + "/url", expect=404)
        link = api(user, "/media/" + file_id + "/url")
        assert link["expiresIn"] <= 300
        preview = send("GET", link["url"])
        assert send("GET", link["url"], headers={"Range": "bytes=2-14"}, expect=206) == preview[2:15]
        assert send("GET", link["url"], headers={"Range": "bytes=-6"}, expect=206) == preview[-6:]
        assert send("GET", api(user, "/media/" + file_id + "/url?variant=source")["url"]) == body
        send("GET", link["url"].replace("/view?", "/source?"), expect=403)
        stored.append(file_id)
    print("PASS ownership, verification, signed length/type/overwrite, complete, real FFmpeg, Range")
    assert api(user, "/daily-journal?date=2026-12-10")["content"] == "Synthetic note"
    album = api(user, "/media?month=2026-12")
    assert album["usedBytes"] == len(photo) + len(video)
    assert [item["id"] for item in album["items"]] == stored
    assert all(send("GET", item["thumbnailUrl"]).startswith(b"\xff\xd8") for item in album["items"])
    assert album["items"][1]["durationMs"] == 1000
    api(user, day + "/order", "PUT", {"ids": [stored[0], stored[0]]}, 400)
    api(other, day + "/order", "PUT", {"ids": stored}, 409)
    api(user, day + "/order", "PUT", {"ids": stored[::-1]}, 204)
    assert [item["id"] for item in api(user, day)["items"]] == stored[::-1]
    assert api(user, day, "POST", upload(video, "video/mp4"), 409)["detail"] == "MEDIA_VIDEOS"
    fake = b"bad image"
    failed = api(user, day, "POST", upload(fake, "image/jpeg"))
    send("PUT", failed["uploadUrl"], fake, {"Content-Type": "image/jpeg", "If-None-Match": "*"})
    api(user, "/media/" + failed["id"] + "/complete", "POST", {})
    assert process_one(db, store)
    assert any(item["failure"] == "MEDIA_TYPE" for item in api(user, day)["items"])
    assert api(user, day)["usedBytes"] == len(photo) + len(video)
    assert len(api(user, "/media?month=2026-12")["items"]) == 2
    print("PASS media-only quota accounting, thumbnail generation, sorting, forged format rejection")
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        def try_reserve(_):
            try:
                return api(user, day, "POST", upload(photo, "image/jpeg"))["id"]
            except AssertionError as error:
                if "received 409" in str(error):
                    return None
                raise
        assert sum(1 for value in pool.map(try_reserve, range(8)) if value) == 5
    assert api(user, day)["usedBytes"] == len(photo) * 6 + len(video)
    db.execute("UPDATE journal_media SET expires_at = now() - interval '1 minute' WHERE user_seq=%s AND status='pending'", (owner,))
    expire(db, store)
    assert api(user, day)["usedBytes"] == len(photo) + len(video)
    api(user, "/media/" + stored[0], "DELETE", expect=204)
    api(user, "/media/" + stored[0] + "/url", expect=404)
    assert api(user, day)["usedBytes"] == len(video)
    api(user, "/daily-journal/2026-12-10", "DELETE", expect=204)
    assert not api(user, day)["items"] and not api(user, day)["usedBytes"]
    assert cleanup(db, store) == 6
    send("GET", link["url"], expect=404)
    db.execute("UPDATE media_cleanup SET due_at=now() WHERE storage_id=%s", (store.id,))
    # Eight staging slots and three reserved derivative names from the rejected attempt.
    assert cleanup(db, store) == 11
    assert not any(p.is_file() for p in store.root.rglob("*"))
    print("PASS concurrent reservations, expired quota, diary deletion, removal of private objects")
    big_owner, big_user = seed(db)
    def big_file(index):
        return f"/diaries/2026-12-{index + 1:02d}/media"
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        def max_reserve(index):
            try:
                return api(big_user, big_file(index), "POST",
                           {"clientId": str(uuid.uuid4()), "type": "video/mp4", "bytes": 100_000_000})["id"]
            except AssertionError as error:
                if "received 409" in str(error):
                    return None
                raise
        assert sum(1 for value in pool.map(max_reserve, range(6)) if value) == 5
    assert api(big_user, big_file(6))["usedBytes"] == 500_000_000
    db.execute("DELETE FROM user_info WHERE seq=%s", (big_owner,))
    assert not db.execute("SELECT 1 FROM journal_media WHERE user_seq=%s", (big_owner,)).fetchall()
    db.execute("UPDATE media_cleanup SET due_at=now() WHERE storage_id=%s", (store.id,))
    assert cleanup(db, store) == 5
    print("PASS 500 MB account cap and cascade cleanup on account deletion")
    failed_upload = api(other, day, "POST", upload(photo, "image/jpeg"))
    api(other, "/media/" + failed_upload["id"] + "/complete", "POST", {})
    for _ in range(3):
        db.execute("UPDATE journal_media SET retry_at=now() WHERE id=%s", (failed_upload["id"],))
        assert process_one(db, store)
    assert api(other, day)["items"][0]["status"] == "failed"
    assert not api(other, day)["usedBytes"]
    api(other, "/media/" + failed_upload["id"], "DELETE", expect=204)
    db.execute("UPDATE media_cleanup SET due_at=now() WHERE storage_id=%s", (store.id,))
    assert cleanup(db, store) == 10
    db.execute("UPDATE media_worker_health SET checked_at=now()-interval '12 minutes' WHERE storage_id=%s", (store.id,))
    assert not api(other, day)["uploadsEnabled"]
    api(other, day, "POST", upload(photo, "image/jpeg"), 503)
    heartbeat(db, store)
    print("PASS interrupted upload retry limit, quota release, stale worker protection")


if __name__ == "__main__":
    store = LocalStore()
    port = int(os.environ["API_PORT"])
    BASE = f"http://127.0.0.1:{port}/api"
    dsn = urllib.parse.urlsplit(os.environ["MEDIA_DATABASE_URL"])
    if dsn.hostname != "127.0.0.1" or dsn.path != "/media_only" or dsn.query:
        raise SystemExit("Use the dedicated disposable loopback database media_only")
    with tempfile.TemporaryDirectory() as temp, psycopg.connect(dsn.geturl(), autocommit=True) as db:
        if (db.execute("SELECT 1 FROM journal_media LIMIT 1").fetchall()
                or db.execute("SELECT 1 FROM media_cleanup LIMIT 1").fetchall()
                or any(p.is_file() for p in store.root.rglob("*"))):
            raise SystemExit("Use a fresh empty test database and private temporary object directory")
        checks(db, store, Path(temp))
