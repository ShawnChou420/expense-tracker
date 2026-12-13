"""Loopback-only development object server. Validates SigV4 and supports video Range."""
import hashlib
import hmac
import os
import re
import tempfile
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, urlencode, urlsplit

from storage import KEY, MAX_FILE, LocalStore, Rejected, copy_exact


def valid_signature(method, path, query, headers, host, secret, now):
    # Strict subset needed by these two signed operations. Never accept arbitrary object paths.
    try:
        values = parse_qs(query, strict_parsing=True)
        if any(len(v) != 1 for v in values.values()):
            return False
        args = {key: v[0] for key, v in values.items()}
        signature = args.pop("X-Amz-Signature")
        stamp = args["X-Amz-Date"]
        issued = datetime.strptime(stamp, "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc)
        lifetime = int(args["X-Amz-Expires"])
        scope = stamp[:8] + "/auto/s3/aws4_request"
        names = "content-length;content-type;host;if-none-match" if method == "PUT" else "host"
        if (headers["host"] != host or args["X-Amz-Credential"] != "local/" + scope
                or args["X-Amz-Algorithm"] != "AWS4-HMAC-SHA256" or args["X-Amz-SignedHeaders"] != names
                or not 0 < lifetime <= 300 or not -15 <= (now - issued).total_seconds() < lifetime):
            return False
        canonical_headers = "".join(f"{key}:{headers[key].strip()}\n" for key in names.split(";"))
        params = urlencode(sorted(args.items()), quote_via=quote)
        canonical = "\n".join([method, path, params, canonical_headers, names, "UNSIGNED-PAYLOAD"])
        to_sign = "\n".join(["AWS4-HMAC-SHA256", stamp, scope, hashlib.sha256(canonical.encode()).hexdigest()])
        key = ("AWS4" + secret).encode()
        for part in scope.split("/"):
            key = hmac.digest(key, part.encode(), "sha256")
        return hmac.compare_digest(signature, hmac.digest(key, to_sign.encode(), "sha256").hex())
    except (AttributeError, TypeError, ValueError, KeyError):
        return False


def byte_range(header, size):
    if header is None:
        return 0, size - 1
    match = re.fullmatch(r"bytes=(\d*)-(\d*)", header)
    if not match or not any(match.groups()):
        raise ValueError
    start, end = match.groups()
    if not start:
        start, end = max(0, size - int(end)), size - 1
    start, end = int(start), min(size - 1, int(end) if end != "" else size - 1)
    if not 0 <= start <= end < size:
        raise ValueError
    return start, end


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # Never log signed URLs.

    def setup(self):
        super().setup()
        self.connection.settimeout(60)

    def end_headers(self):
        origin = self.headers.get("Origin")
        if origin in self.server.origins:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "PUT, GET, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, If-None-Match, Range")
            self.send_header("Access-Control-Expose-Headers", "Content-Range, Accept-Ranges, Content-Length")
        self.send_header("Cache-Control", "private, no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204 if self.headers.get("Origin") in self.server.origins else 403)
        self.end_headers()

    def authorize(self):
        store = self.server.store
        req = urlsplit(self.path)
        key = req.path.removeprefix("/media-local/")
        prefix = "staging/" if self.command == "PUT" else "private/"
        if (not req.path.startswith("/media-local/") or not key.startswith(prefix) or not KEY.fullmatch(key)
                or not valid_signature(self.command, req.path, req.query, self.headers,
                                       store.host, self.server.secret, datetime.now(timezone.utc))):
            self.send_error(403)
            return None
        return store.path(key)

    def do_PUT(self):
        target = self.authorize()
        if target is None:
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if (not 0 < size <= MAX_FILE or "Transfer-Encoding" in self.headers
                    or self.headers.get("If-None-Match") != "*"):
                self.send_error(400)
                return
            target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(dir=target.parent) as sink:
                copy_exact(self.rfile, sink, size)
                sink.flush()
                os.link(sink.name, target)
            self.send_response(200)
            self.end_headers()
        except FileExistsError:
            self.send_error(412)
        except (ValueError, Rejected, OSError):
            self.send_error(400)

    def do_GET(self):
        target = self.authorize()
        if target is None:
            return
        if not target.is_file():
            self.send_error(404)
            return
        with target.open("rb") as source:
            size = os.fstat(source.fileno()).st_size
            partial = "Range" in self.headers
            try:
                start, end = byte_range(self.headers.get("Range"), size)
            except ValueError:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                self.end_headers()
                return
            mime = "image/jpeg" if source.read(2) == b"\xff\xd8" else "video/mp4"
            self.send_response(206 if partial else 200)
            if target.name == "source":
                self.send_header("Content-Disposition", "attachment")
                mime = "application/octet-stream"
            self.send_header("Content-Type", mime)
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Length", str(end - start + 1))
            if partial:
                self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
            self.end_headers()
            source.seek(start)
            try:
                copy_exact(source, self.wfile, end - start + 1)
            except (BrokenPipeError, ConnectionResetError):
                pass


if __name__ == "__main__":
    store = LocalStore()
    with ThreadingHTTPServer(("127.0.0.1", store.port), Handler) as server:
        server.store = store
        server.secret = os.environ["MEDIA_LOCAL_SECRET"]
        server.origins = {o.strip() for o in os.environ["MEDIA_LOCAL_ORIGINS"].split(",")}
        if len(server.secret) < 32 or not all(
                re.fullmatch(r"https?://(localhost|127\.0\.0\.1):\d+", origin) for origin in server.origins):
            raise ValueError("Use a fresh development secret and explicit loopback origins")
        server.serve_forever()
