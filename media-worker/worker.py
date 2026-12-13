"""One isolated FFmpeg job at a time. Run outside the HTTP service with a restricted DB user."""
import argparse
import logging
import os
import shutil
import signal
import tempfile
import time
import uuid
from pathlib import Path

import psycopg

from storage import Rejected, open_store
from transcode import convert

logger = logging.getLogger("journal.worker")


def heartbeat(db, store):
    db.execute("""
        INSERT INTO media_worker_health(storage_id) VALUES (%s)
        ON CONFLICT (storage_id) DO UPDATE SET checked_at = now()
        """, (store.id,))


def expire(db, store):
    db.execute("DELETE FROM media_upload_attempt WHERE created_at < now() - interval '1 hour'")
    db.execute("""
        DELETE FROM journal_media WHERE storage_id = %s
            AND ((status = 'pending' AND expires_at <= now())
                 OR (status = 'failed' AND expires_at < now() - interval '24 hours'))
        """, (store.id,))
    db.execute("""
        UPDATE journal_media SET status='failed', failure_code='MEDIA_PROCESSING', object_id=NULL, lease_until=NULL
        WHERE storage_id = %s AND status='processing' AND attempts >= 3 AND lease_until < now()
        """, (store.id,))


def cleanup(db, store):
    # Lease one deletion per statement. A crash leaves it eligible for retry.
    count = 0
    for _ in range(24):
        row = db.execute("""
            UPDATE media_cleanup SET due_at = now() + interval '3 minutes', attempts = attempts + 1
            WHERE storage_id = %s AND object_key = (
                SELECT object_key FROM media_cleanup WHERE storage_id = %s AND due_at <= now()
                ORDER BY due_at FOR UPDATE SKIP LOCKED LIMIT 1)
            RETURNING object_key, attempts
            """, (store.id, store.id)).fetchone()
        if not row:
            break
        key, attempts = row
        try:
            store.delete(key)
            db.execute("DELETE FROM media_cleanup WHERE storage_id = %s AND object_key = %s", (store.id, key))
        except Exception:
            logger.error("Object cleanup failed, retry scheduled (attempt %d)", attempts)
            db.execute("""
                UPDATE media_cleanup SET due_at = now() + %s * interval '1 minute'
                WHERE storage_id = %s AND object_key = %s
                """, (min(60, 2 ** min(attempts, 6)), store.id, key))
            break
        count += 1
    return count


def publish(store, job, destination):
    _, staging, size, mime, _ = job
    movie = mime.startswith("video/")
    with tempfile.TemporaryDirectory(prefix="journal-") as tmp:
        source = Path(tmp) / "source"
        view = Path(tmp) / ("view.mp4" if movie else "view.jpg")
        thumb = Path(tmp) / "thumb.jpg"
        store.download(f"staging/{staging}", source, size, mime)
        duration = convert(source, mime, view, thumb)
        base = f"private/{destination}/"
        # Never let the browser PUT any of these objects. Each processing attempt owns fresh keys.
        store.publish(base + "source", source, mime)
        store.publish(base + "view", view, "video/mp4" if movie else "image/jpeg")
        store.publish(base + "thumb", thumb, "image/jpeg")
        return duration


def timeout(signum, frame):
    raise TimeoutError


def process_one(db, store):
    destination = uuid.uuid4()
    job = db.execute("""
        UPDATE journal_media SET object_id = %s, attempts = attempts + 1,
            lease_until = now() + interval '6 minutes'
        WHERE id = (
            SELECT id FROM journal_media WHERE storage_id = %s AND status='processing'
                AND retry_at <= now() AND (lease_until IS NULL OR lease_until < now()) AND attempts < 3
            ORDER BY retry_at, created_at FOR UPDATE SKIP LOCKED LIMIT 1)
        RETURNING id, staging_id, bytes, content_type, attempts
        """, (destination, store.id)).fetchone()
    if not job:
        return False
    file_id, _, _, _, attempts = job
    try:
        signal.alarm(300)
        duration = publish(store, job, destination)
        # If a user deleted the item meanwhile, the transactional cleanup trigger owns the keys.
        db.execute("""
            UPDATE journal_media SET status='ready', duration_ms=%s, lease_until=NULL
            WHERE id=%s AND object_id=%s AND status='processing'
            """, (duration, file_id, destination))
    except Exception as error:
        permanent = isinstance(error, Rejected)
        state = "failed" if permanent or attempts >= 3 else "processing"
        code = str(error) if permanent else "MEDIA_PROCESSING"
        if not permanent:
            logger.warning("Media worker transient failure (%s), attempt %d", type(error).__name__, attempts)
        db.execute("""
            UPDATE journal_media SET status=%s, failure_code=%s, object_id=NULL, lease_until=NULL,
                retry_at = now() + %s * interval '5 seconds'
            WHERE id=%s AND object_id=%s AND status='processing'
            """, (state, code if state == "failed" else None, attempts, file_id, destination))
    finally:
        signal.alarm(0)
    return True


def stop(signum, frame):
    # Leave the lease recoverable and let TemporaryDirectory remove local copies.
    raise SystemExit


def work(db, store, once):
    pause = max(1, min(120, int(os.environ.get("MEDIA_POLL_SECONDS", "5"))))
    next_check = 0
    while True:
        if time.monotonic() >= next_check:
            heartbeat(db, store)
            expire(db, store)
            next_check = time.monotonic() + 60
        cleaned = cleanup(db, store)
        processed = process_one(db, store)
        if not processed and not cleaned:
            if once:
                return
            time.sleep(pause)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--once", action="store_true", help="Drain available work and exit")
    args = parser.parse_args()
    if not all(shutil.which(x) for x in ("ffmpeg", "ffprobe")):
        raise SystemExit("Install FFmpeg and FFprobe")
    os.umask(0o077)
    store = open_store()
    signal.signal(signal.SIGALRM, timeout)
    signal.signal(signal.SIGTERM, stop)
    while True:
        try:
            with psycopg.connect(os.environ["MEDIA_DATABASE_URL"], autocommit=True, connect_timeout=10,
                                 prepare_threshold=None) as db:
                work(db, store, args.once)
            return
        except psycopg.Error:
            logger.error("Media database unavailable or migration missing")
            if args.once:
                raise SystemExit(1) from None
            time.sleep(15)


if __name__ == "__main__":
    main()
