"""Private object stores. No object keys, credentials or URLs are printed."""
import hashlib
import os
import re
import shutil
from contextlib import closing
from pathlib import Path

MAX_FILE = 100_000_000
ID = r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
KEY = re.compile(rf"(?:staging/{ID}|private/{ID}/(?:source|view|thumb))")


class Rejected(Exception):
    """A permanent failure with a safe, localizable code."""


def storage_id(path):
    return hashlib.sha256(path.encode()).hexdigest()


def checked(key):
    if not KEY.fullmatch(key):
        raise ValueError("Unknown object type")
    return key


def copy_exact(source, sink, size):
    if not 0 < size <= MAX_FILE:
        raise Rejected("MEDIA_SIZE")
    remaining = size
    while remaining:
        chunk = source.read(min(remaining, 64 * 1024))
        if not chunk:
            raise Rejected("MEDIA_SIZE")
        sink.write(chunk)
        remaining -= len(chunk)


class LocalStore:
    """Only for isolated local testing, outside the public document root."""

    def __init__(self):
        profiles = set(os.environ.get("SPRING_PROFILES_ACTIVE", "").split(","))
        if (os.environ.get("MEDIA_STORAGE") != "local" or "media-local" not in profiles
                or profiles & {"prod", "production"} or "RENDER" in os.environ
                or os.environ.get("SERVER_ADDRESS") != "127.0.0.1"):
            raise ValueError("Loopback test storage only")
        self.port = int(os.environ.get("MEDIA_LOCAL_PORT", "55981"))
        self.host = f"127.0.0.1:{self.port}"
        self.id = storage_id(self.host + "/media-local")
        self.root = Path(os.environ["MEDIA_LOCAL_DIR"]).resolve(strict=True)
        if not self.root.is_dir() or self.root.stat().st_mode & 0o077:
            raise ValueError("Use a dedicated private directory created with mktemp -d")

    def path(self, key):
        path = (self.root / checked(key)).resolve()
        if self.root not in path.parents:
            raise ValueError("Invalid object path")
        return path

    def download(self, key, target, size, mime):
        path = self.path(key)
        if path.stat().st_size != size:
            raise Rejected("MEDIA_SIZE")
        with path.open("rb") as source, target.open("xb") as sink:
            copy_exact(source, sink, size)

    def publish(self, key, path, mime):
        target = self.path(key)
        target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with path.open("rb") as source, target.open("xb") as sink:
            shutil.copyfileobj(source, sink, 64 * 1024)

    def delete(self, key):
        path = self.path(key)
        path.unlink(missing_ok=True)
        if key.startswith("private/"):
            try:
                path.parent.rmdir()
            except OSError:
                pass  # Other variants may still be in the queue.


class R2Store:
    def __init__(self):
        import boto3
        from botocore.config import Config

        endpoint = os.environ["R2_ENDPOINT"].removesuffix("/")
        self.bucket = os.environ["R2_BUCKET"]
        if (not re.fullmatch(r"https://[0-9a-f]{32}(\.(eu|fedramp))?\.r2\.cloudflarestorage\.com", endpoint)
                or not re.fullmatch(r"[a-z0-9][a-z0-9-]{1,61}[a-z0-9]", self.bucket)):
            raise ValueError("Invalid R2 storage settings")
        access, secret = os.environ["R2_ACCESS_KEY_ID"], os.environ["R2_SECRET_ACCESS_KEY"]
        if not access or not secret:
            raise ValueError("Missing R2 credentials")
        self.id = storage_id(endpoint.removeprefix("https://") + "/" + self.bucket)
        self.client = boto3.client(
            "s3", endpoint_url=endpoint, region_name="auto",
            aws_access_key_id=access, aws_secret_access_key=secret,
            config=Config(signature_version="s3v4", connect_timeout=10, read_timeout=30,
                          retries={"total_max_attempts": 2}, request_checksum_calculation="when_required",
                          response_checksum_validation="when_required", s3={"addressing_style": "path"}))

    def download(self, key, target, size, mime):
        # Validate a single GET snapshot, never read from staging again for publication.
        obj = self.client.get_object(Bucket=self.bucket, Key=checked(key))
        with closing(obj["Body"]) as stream:
            if obj["ContentLength"] != size:
                raise Rejected("MEDIA_SIZE")
            if obj.get("ContentType") != mime:
                raise Rejected("MEDIA_TYPE")
            with target.open("xb") as sink:
                copy_exact(stream, sink, size)

    def publish(self, key, path, mime):
        disposition = "inline"
        if key.endswith("/source"):
            suffix = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic",
                      "image/heif": "heif", "video/quicktime": "mov", "video/mp4": "mp4"}[mime]
            disposition = f'attachment; filename="diary.{suffix}"'
            mime = "application/octet-stream"
        with path.open("rb") as source:
            self.client.put_object(
                Bucket=self.bucket, Key=checked(key), Body=source, ContentType=mime, IfNoneMatch="*",
                ContentDisposition=disposition, ContentLength=path.stat().st_size,
                CacheControl="private, no-store")

    def delete(self, key):
        self.client.delete_object(Bucket=self.bucket, Key=checked(key))


def open_store():
    mode = os.environ.get("MEDIA_STORAGE")
    if mode == "local":
        return LocalStore()
    if mode == "r2":
        return R2Store()
    raise ValueError("No private store configured")
