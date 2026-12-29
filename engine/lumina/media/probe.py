"""ffprobe wrapper producing MediaItem fields."""

from __future__ import annotations

import json
import os
import shutil
import stat as filemode
import subprocess
from copy import deepcopy
from functools import lru_cache
from pathlib import Path

from .. import timebase
from ..adb.quiet_process import NO_WINDOW

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".bmp", ".tif", ".tiff", ".webp", ".gif", ".psd"}


class ProbeError(Exception):
    pass


def _user_path_dirs() -> list[str]:
    """PATH entries a login session would have but this process may not.

    The MCP server can be started over SSH, where the session only gets the
    machine PATH. Tools installed per-user (winget, scoop, a manual FFmpeg
    folder added to the user PATH) are then invisible to shutil.which even
    though the GUI, launched from the desktop, finds them. Merge the user
    PATH from the registry and the usual per-user install locations.
    """
    dirs: list[str] = []
    if os.name == "nt":
        try:
            import winreg

            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Environment") as key:
                user_path, _ = winreg.QueryValueEx(key, "Path")
            dirs.extend(os.path.expandvars(user_path).split(os.pathsep))
        except OSError:
            pass
        home = Path.home()
        local = Path(os.environ.get("LOCALAPPDATA", home / "AppData" / "Local"))
        program_files = Path(os.environ.get("ProgramFiles", r"C:\Program Files"))
        dirs.extend(str(p) for p in (
            local / "Microsoft" / "WinGet" / "Links",
            home / "scoop" / "shims",
            home / ".local" / "bin",
            Path(r"C:\ProgramData\chocolatey\bin"),
            program_files / "ffmpeg" / "bin",
        ))
    return [d for d in dirs if d]


def _find_tool(name: str, env_var: str) -> str:
    override = os.environ.get(env_var)
    if override:
        return override
    found = shutil.which(name)
    if found:
        return found
    extra = _user_path_dirs()
    if extra:
        found = shutil.which(name, path=os.pathsep.join(extra))
        if found:
            return found
    # Bare name: the eventual FileNotFoundError names the missing tool.
    return name


def ffprobe_bin() -> str:
    return _find_tool("ffprobe", "LUMINA_FFPROBE")


def ffmpeg_bin() -> str:
    return _find_tool("ffmpeg", "LUMINA_FFMPEG")


def run_ffprobe(path: str) -> dict:
    cmd = [ffprobe_bin(), "-v", "error", "-print_format", "json", "-show_format", "-show_streams", path]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", timeout=60, **NO_WINDOW)
    except FileNotFoundError as exc:
        raise ProbeError("ffprobe not found; install FFmpeg or set LUMINA_FFPROBE") from exc
    if proc.returncode != 0:
        raise ProbeError(proc.stderr.strip() or f"ffprobe failed for {path}")
    return json.loads(proc.stdout or "{}")


def probe(path: str) -> dict:
    """Return ``{name, kind, duration, video, audio}`` for a media file."""
    p = Path(path)
    try:
        stat = p.stat()
    except FileNotFoundError as exc:
        raise ProbeError(f"file not found: {path}") from exc
    if not filemode.S_ISREG(stat.st_mode):
        raise ProbeError(f"file not found: {path}")
    # Media items own their metadata; editing one import must not mutate another.
    result = deepcopy(_probe_file(str(p.absolute()), stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns))
    result["name"] = p.name
    return result


@lru_cache(maxsize=512)
def _probe_file(path: str, size: int, mtime_ns: int, ctime_ns: int) -> dict:
    p = Path(path)
    info = run_ffprobe(path)
    streams = info.get("streams", [])
    vstream = next(
        (s for s in streams if s.get("codec_type") == "video" and not s.get("disposition", {}).get("attached_pic")),
        None,
    )
    astream = next((s for s in streams if s.get("codec_type") == "audio"), None)
    if vstream is None and astream is None:
        raise ProbeError(f"no audio or video streams in {path}")

    is_image = vstream is not None and astream is None and (
        p.suffix.lower() in IMAGE_EXTS or vstream.get("codec_name") in {"png", "mjpeg", "bmp", "tiff", "webp"}
        and float(info.get("format", {}).get("duration") or 0) <= 0.05
    )

    video = None
    if vstream is not None:
        rate = vstream.get("avg_frame_rate") or vstream.get("r_frame_rate") or "30/1"
        try:
            fn, fd = timebase.parse_rate(rate)
            timebase.ticks_per_frame(fn, fd)
        except (ValueError, ZeroDivisionError):
            fn, fd = 30, 1
        video = {
            "width": int(vstream.get("width") or 0),
            "height": int(vstream.get("height") or 0),
            "fps_num": fn,
            "fps_den": fd,
            "codec": vstream.get("codec_name", ""),
            "pix_fmt": vstream.get("pix_fmt", ""),
        }
    audio = None
    if astream is not None:
        audio = {
            "channels": int(astream.get("channels") or 2),
            "sample_rate": int(astream.get("sample_rate") or 48000),
            "codec": astream.get("codec_name", ""),
        }

    duration_s = float(info.get("format", {}).get("duration") or 0)
    if not duration_s:
        for s in (vstream, astream):
            if s and s.get("duration"):
                duration_s = float(s["duration"])
                break
    kind = "image" if is_image else ("video" if video else "audio")
    return {
        "name": p.name,
        "kind": kind,
        "duration": 0 if is_image else timebase.seconds_to_ticks(duration_s),
        "video": video,
        "audio": audio,
    }

