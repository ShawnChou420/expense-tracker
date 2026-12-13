"""Constrained FFmpeg jobs. Inputs come from private temporary files, never URLs."""
import json
import math
import os
import resource
import subprocess
import sys
import tempfile

from storage import Rejected

MIME = {
    "image/jpeg": ("jpeg_pipe", ("mjpeg",)),
    "image/png": ("png_pipe", ("png",)),
    "image/webp": ("webp_pipe", ("webp",)),
    "image/heic": ("mov", ("hevc",)),
    "image/heif": ("mov", ("hevc",)),
    "video/mp4": ("mov", ("h264", "hevc")),
    "video/quicktime": ("mov", ("h264", "hevc")),
}


def check_header(path, mime):
    with path.open("rb") as source:
        data = source.read(64)
    brand = data[8:12] if data[4:8] == b"ftyp" else b""
    heic = brand in (b"heic", b"heix", b"mif1", b"MiHE", b"MiHB")
    valid = {
        "image/jpeg": data[:3] == b"\xff\xd8\xff",
        "image/png": data[:8] == b"\x89PNG\r\n\x1a\n" and b"acTL" not in data,
        "image/webp": data[:4] == b"RIFF" and data[8:12] == b"WEBP"
                      and not (data[12:16] == b"VP8X" and len(data) > 20 and data[20] & 2),
        "image/heic": heic,
        "image/heif": heic,
        "video/mp4": brand in (b"isom", b"iso2", b"iso4", b"iso5", b"iso6", b"mp41", b"mp42", b"avc1", b"M4V "),
        "video/quicktime": brand == b"qt  ",
    }
    if not valid.get(mime):
        raise Rejected("MEDIA_TYPE")


def run(args, seconds, max_bytes, probe=False):
    # The worker is single-threaded. Pass no database or bucket credentials to the codec.
    def limits():
        resource.setrlimit(resource.RLIMIT_CPU, (seconds, seconds + 2))
        resource.setrlimit(resource.RLIMIT_FSIZE, (max_bytes, max_bytes))
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
        resource.setrlimit(resource.RLIMIT_NOFILE, (64, 64))
        if sys.platform.startswith("linux"):
            memory = 1024 * 1024 * 1024
            resource.setrlimit(resource.RLIMIT_AS, (memory, memory))

    with tempfile.TemporaryFile() as output:
        result = subprocess.run(args, timeout=seconds + 5, stdin=subprocess.DEVNULL,
                                stdout=output, stderr=subprocess.DEVNULL, preexec_fn=limits,
                                env={"PATH": os.environ["PATH"], "LC_ALL": "C"}, check=False)
        if result.returncode:
            raise Rejected("MEDIA_DECODE")
        if probe:
            output.seek(0)
            try:
                return json.loads(output.read(128_000))
            except ValueError:
                raise Rejected("MEDIA_DECODE") from None


def inspect(path, mime):
    demuxer, codecs = MIME[mime]
    common = ["-v", "error", "-max_alloc", "268435456", "-protocol_whitelist", "file",
              "-threads", "1", "-f", demuxer, "-i", str(path)]
    meta = run(["ffprobe", *common, "-show_entries",
                "stream=codec_type,codec_name,width,height,duration,nb_frames:format=duration",
                "-of", "json"], 10, 128_000, probe=True)
    streams = meta.get("streams", [])
    videos = [s for s in streams if s.get("codec_type") == "video"]
    audio = [s for s in streams if s.get("codec_type") == "audio"]
    movie = mime.startswith("video/")
    if (len(videos) != 1 or videos[0].get("codec_name") not in codecs
            or len(audio) > int(movie) or any(s.get("codec_name") != "aac" for s in audio)):
        raise Rejected("MEDIA_TYPE")
    video = videos[0]
    width, height = video.get("width", 0), video.get("height", 0)
    max_pixels, edge = (8_400_000, 4096) if movie else (50_000_000, 10_000)
    if min(width, height) < 2 or max(width, height) > edge or width * height > max_pixels:
        raise Rejected("MEDIA_DIMENSIONS")
    duration = None
    if movie:
        try:
            duration = float(meta["format"]["duration"])
            if not math.isfinite(duration) or not 0 < duration <= 60:
                raise ValueError
            frames = int(video.get("nb_frames", 0))
            if frames > 60 * 120:
                raise ValueError
        except (KeyError, TypeError, ValueError):
            raise Rejected("MEDIA_DURATION") from None
    return common, duration


def convert(source, mime, view, thumb):
    check_header(source, mime)
    common, duration = inspect(source, mime)
    base = ["ffmpeg", "-nostdin", "-xerror", "-filter_threads", "1"]
    strip = ["-map", "0:v:0", "-map_metadata", "-1", "-map_chapters", "-1"]
    jpeg = ["-an", "-frames:v", "1", "-c:v", "mjpeg", "-q:v", "3", "-threads", "1"]

    def scale(edge):
        return (f"scale='min(iw,{edge})':'min(ih,{edge})':force_original_aspect_ratio=decrease"
                ":force_divisible_by=2,setsar=1")

    if duration is None:
        run([*base, *common, *strip, "-vf", scale(2560), *jpeg, str(view)], 25, 15_000_000)
    else:
        # Decode and re-encode both streams. Source metadata and container attachments never reach previews.
        run([*base, *common, *strip, "-map", "0:a:0?", "-vf", scale(1280) + ",fps=30",
             "-c:v", "libx264", "-profile:v", "main", "-preset", "veryfast", "-crf", "22",
             "-threads", "1", "-pix_fmt", "yuv420p", "-maxrate", "6M", "-bufsize", "12M",
             "-c:a", "aac", "-ac", "2", "-ar", "48000", "-b:a", "128k",
             "-movflags", "+faststart", "-t", "61", str(view)], 115, 100_000_000)
        # Leave one extra second to reject deceptive container timestamps instead of truncating.
        _, actual_duration = inspect(view, "video/mp4")
        if abs(duration - actual_duration) > 0.5:
            raise Rejected("MEDIA_DECODE")
        duration = actual_duration
    if not view.exists() or not view.stat().st_size:
        raise Rejected("MEDIA_DECODE")
    run([*base, "-v", "error", "-max_alloc", "268435456", "-threads", "1", "-protocol_whitelist", "file",
         "-i", str(view), *strip, "-vf", scale(480), *jpeg, str(thumb)], 15, 2_000_000)
    if not thumb.exists() or not thumb.stat().st_size:
        raise Rejected("MEDIA_DECODE")
    return max(1, round(duration * 1000)) if duration is not None else None
