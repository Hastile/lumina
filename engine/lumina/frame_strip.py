"""get_frame_strip: one image of rendered frames at several times.

Checking a laid cut plan used to take one get_frame_image per shot (100-175
per Short). A strip shows every shot's frame at once, numbered, at a size
that still shows who is on screen and whether the caption covers a face.
"""

from __future__ import annotations

import base64
import hashlib
import io
import json
import os
from collections import OrderedDict
from threading import Lock

from PIL import Image, ImageDraw

from . import timebase
from .commands.project import seq_of
from .commands.registry import CommandError, resolve_time
from .render.compositor import Compositor

TOOL = (
    "Look at many moments of the edit in one image: rendered sequence frames at the given times "
    "(e.g. each shot's start + a few frames, after clip_place_shots), tiled in order and numbered. "
    "Stills only: no rhythm or motion verdict from them.",
    {"type": "object", "properties": {
        "sequence_id": {"type": "string"},
        "times": {"type": "array", "minItems": 1, "maxItems": 48, "items": {"type": ["string", "integer"]},
                  "description": "sequence times ('128f', '4.2s' or ticks)"},
        "height": {"type": "integer", "default": 480, "minimum": 160, "maximum": 960,
                   "description": "tile height in pixels"}},
     "required": ["times"]})
PER_ROW = 8
_CACHE_LIMIT = 16 * 1024 * 1024
_cache: OrderedDict[tuple, tuple[bytes, str]] = OrderedDict()
_cache_size = 0
_render_lock = Lock()


def tile(frames: list[Image.Image], labels: list[str], height: int) -> Image.Image:
    tiles = []
    for im in frames:
        w = max(1, round(im.width * height / im.height))
        tiles.append(im if im.mode == "RGB" and im.size == (w, height)
                     else im.convert("RGB").resize((w, height), Image.Resampling.LANCZOS))
    rows = [tiles[i:i + PER_ROW] for i in range(0, len(tiles), PER_ROW)]
    gap = 6
    width = max(sum(t.width for t in r) + gap * (len(r) - 1) for r in rows)
    sheet = Image.new("RGB", (width, len(rows) * height + gap * (len(rows) - 1)), (24, 24, 24))
    draw = ImageDraw.Draw(sheet)
    n = 0
    for ri, r in enumerate(rows):
        x, y = 0, ri * (height + gap)
        for t in r:
            sheet.paste(t, (x, y))
            text = f"{n + 1} {labels[n]}"
            draw.rectangle((x, y, x + 8 + 7 * len(text), y + 18), fill=(255, 214, 0))
            draw.text((x + 4, y + 3), text, fill=(0, 0, 0))
            x += t.width + gap
            n += 1
    return sheet


def _files(value):
    """Include image layers and nested-sequence media as well as ordinary sources."""
    if isinstance(value, dict):
        for k, child in value.items():
            if (k == "path" or k.endswith("_path")) and isinstance(child, str) and os.path.isabs(child):
                yield child
            elif isinstance(child, (dict, list)):
                yield from _files(child)
    elif isinstance(value, list):
        for child in value:
            yield from _files(child)


def _revision(doc: dict) -> tuple:
    render_doc = {"media": doc["media"], "sequences": {
        sid: {k: seq[k] for k in ("settings", "video_tracks", "tracks")}
        for sid, seq in doc["sequences"].items()}}
    digest = hashlib.sha256(json.dumps(render_doc, sort_keys=True).encode()).digest()
    sources = []
    for path in sorted(set(_files(render_doc))):
        try:
            st = os.stat(path)
            sources.append((path, st.st_size, st.st_mtime_ns, st.st_ctime_ns))
        except OSError:
            sources.append((path, None))
    return digest, tuple(sources)


def strip(engine, args: dict, *, metadata: dict | None = None) -> tuple[bytes, str]:
    """Render one immutable sequence view and reuse identical finished strips."""
    global _cache_size
    times, height = args.get("times"), args.get("height", 480)
    if not isinstance(times, list) or not 1 <= len(times) <= 48 or type(height) is not int or not 160 <= height <= 960:
        raise CommandError("BAD_PARAMS", "supply 1–48 frame times and a tile height of 160–960")
    with _render_lock:
        snapshot = engine.dispatch("snapshot", {})
        doc = snapshot["document"]
        seq = seq_of(doc, args.get("sequence_id"))
        st = seq["settings"]
        fps = st["fps_num"], st["fps_den"]
        ticks = tuple(resolve_time(t, st) for t in times)
        if len(ticks) * max(1, round(st["width"] * height / st["height"])) * height > 48_000_000:
            raise CommandError("BAD_PARAMS", "Frame strip exceeds 48 megapixels; lower the tile height or request fewer frames.")
        rev = _revision(doc)
        key = (seq["id"], rev, ticks, height)
        if metadata is not None:
            metadata.update(cache_hit=key in _cache, frames=len(ticks), unique_frames=len(set(ticks)))
        if key in _cache:
            _cache.move_to_end(key)
            return _cache[key]
        result, warnings = _render(doc, seq["id"], ticks, fps, height)
        after = engine.dispatch("snapshot", {})
        if snapshot.get("path") != after.get("path") or rev != _revision(after["document"]):
            raise CommandError("STATE_CHANGED", "Project or source files changed during rendering. Inspect the current state before retrying.")
        if not warnings and len(result[0]) <= _CACHE_LIMIT:
            _cache[key] = result
            _cache_size += len(result[0])
            while _cache_size > _CACHE_LIMIT:
                _cache_size -= len(_cache.popitem(last=False)[1][0])
        return result


def _render(doc, sequence_id, ticks, fps, height):
    rendered, warnings = {}, []
    comp = Compositor(doc, sequence_id, warnings.append)
    try:
        for tick in sorted(set(ticks)):
            im = comp.frame(tick).convert("RGB")
            width = max(1, round(im.width * height / im.height))
            rendered[tick] = im.resize((width, height), Image.Resampling.LANCZOS)
    finally:
        comp.close()
    labels = [timebase.timecode(tick, *fps) for tick in ticks]
    sheet = tile([rendered[tick] for tick in ticks], labels, height)
    buf = io.BytesIO()
    sheet.save(buf, "JPEG", quality=82)
    legend = " ".join(f"{i + 1}={lab}" for i, lab in enumerate(labels))
    if warnings:
        legend += "\nRender warnings: " + "; ".join(dict.fromkeys(warnings))
    return (buf.getvalue(), legend), warnings


def result(engine, args: dict):
    from mcp import types

    metadata = {}
    data, legend = strip(engine, args, metadata=metadata)
    return types.CallToolResult(content=[
        types.ImageContent(type="image", data=base64.b64encode(data).decode("ascii"), mime_type="image/jpeg"),
        types.TextContent(type="text", text=legend)], _meta={"lumina": metadata})
