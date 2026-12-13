"""No live R2 credentials or network access required."""
import io
import os
import shutil
import subprocess
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

from botocore.response import StreamingBody
from botocore.stub import ANY, Stubber
from local_store import byte_range
from storage import R2Store, Rejected, checked, copy_exact
from transcode import check_header, convert, inspect


class ObjectTest(unittest.TestCase):
    def test_range_and_bounds(self):
        self.assertEqual(byte_range("bytes=3-", 10), (3, 9))
        self.assertEqual(byte_range("bytes=0-999", 10), (0, 9))
        self.assertEqual(byte_range("bytes=-4", 10), (6, 9))
        for invalid in ["bytes=-0", "bytes=10-10", "bytes=3-2", "bytes=1-2,5-7"]:
            with self.assertRaises(ValueError):
                byte_range(invalid, 10)
        with self.assertRaises(Rejected):
            copy_exact(io.BytesIO(b"x"), io.BytesIO(), 10)
        for invalid in ["source", "../source", "private/../../file"]:
            with self.assertRaises(ValueError):
                checked(invalid)

    def test_object_api_contract(self):
        with patch.dict(os.environ, {
            "R2_ENDPOINT": "https://" + "a" * 32 + ".r2.cloudflarestorage.com",
            "R2_BUCKET": "local-example",
            "R2_ACCESS_KEY_ID": uuid.uuid4().hex,
            "R2_SECRET_ACCESS_KEY": uuid.uuid4().hex,
        }):
            store = R2Store()
        source = "staging/" + str(uuid.uuid4())
        target = "private/" + str(uuid.uuid4()) + "/view"
        payload = b"synthetic"
        with Stubber(store.client) as stub, tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "mock"
            stub.add_response("get_object", {
                "Body": StreamingBody(io.BytesIO(payload),len(payload)),
                "ContentLength": len(payload), "ContentType": "image/jpeg",
            }, {"Bucket": store.bucket, "Key": source})
            store.download(source, path, len(payload), "image/jpeg")
            self.assertEqual(path.read_bytes(), payload)
            stub.add_response("put_object", {}, {
                "Bucket": store.bucket, "Key": target, "Body": ANY,
                "ContentType": "image/jpeg", "IfNoneMatch": "*",
                "ContentDisposition": "inline", "ContentLength": len(payload),
                "CacheControl": "private, no-store",
            })
            store.publish(target, path, "image/jpeg")
            stub.add_response("delete_object", {}, {"Bucket": store.bucket, "Key": source})
            store.delete(source)
            stub.assert_no_pending_responses()


class ConverterTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)

    def fixture(self, name, *options, size="96x128", rate=5):
        target = self.folder / name
        subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i",
                        f"testsrc=size={size}:rate={rate}", *options, str(target)],
                       check=True, timeout=30)
        return target

    def test_images_thumbnail_and_type_spoof(self):
        for ext, mime in [("png", "image/png"), ("jpg", "image/jpeg"), ("webp", "image/webp")]:
            if ext == "webp" and shutil.which("cwebp"):
                photo = self.folder / "source.webp"
                subprocess.run(["cwebp", "-quiet", str(self.folder / "source.png"), "-o", str(photo)], check=True)
            else:
                photo = self.fixture("source." + ext, "-frames:v", "1")
            with self.assertRaises(Rejected):
                check_header(photo, "video/mp4")
            _, thumb = self.render(photo, mime)
            check_header(thumb, "image/jpeg")
        fake = self.folder / "bad.jpg"
        fake.write_bytes(b"\xff\xd8\xffdummy image")
        with self.assertRaises(Rejected):
            self.render(fake, "image/jpeg")

    def location(self, path):
        return subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format_tags=location",
                                       "-of", "csv=p=0", str(path)], timeout=10).strip()

    def render(self, path, mime):
        base = self.folder / uuid.uuid4().hex
        thumb = base.with_suffix(".thumb.jpg")
        view = base.with_suffix(".mp4" if mime.startswith("video/") else ".jpg")
        duration = convert(path, mime, view, thumb)
        if mime.startswith("video/"):
            self.assertEqual(duration, 1000)
            self.assertFalse(self.location(view))
            self.assertFalse(self.location(thumb))
        return view, thumb

    def test_vertical_and_horizontal_with_audio_and_location_removed(self):
        for size in ("96x128", "128x96"):
            movie = self.fixture(
                size + ".mp4", "-f", "lavfi", "-i", "sine=frequency=440", "-t", "1",
                "-metadata", "location=+34.1234+150.0000/", "-c:v", "libx264",
                "-pix_fmt", "yuv420p", "-c:a", "aac", size=size)
            self.assertIn(b"+34.", self.location(movie))
            view, thumb = self.render(movie, "video/mp4")
            self.assertTrue(b"mp4a" in view.read_bytes())
            check_header(thumb, "image/jpeg")

    def test_duration_limit(self):
        for seconds in (60, 61):
            movie = self.fixture(f"{seconds}.mp4", "-t", str(seconds), "-c:v", "libx264",
                                 "-pix_fmt", "yuv420p", rate=1)
            if seconds == 60:
                self.assertEqual(inspect(movie, "video/mp4")[1], 60)
            else:
                with self.assertRaisesRegex(Rejected, "MEDIA_DURATION"):
                    inspect(movie, "video/mp4")


if __name__ == "__main__":
    unittest.main()
