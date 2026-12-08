"""Scoped grammar and frame evidence from a single live document snapshot."""
from __future__ import annotations

import json
import subprocess
from bisect import bisect_left, bisect_right
from pydantic import Field, ValidationError

from . import shorts_check, timebase
from .adb.quiet_process import NO_WINDOW
from .commands.project import seq_of
from .commands.registry import CommandError, Params, TimeValue, resolve_time
from .commands.timeline import sequence_end
from .frame_review import evidence
from .media.probe import ffprobe_bin
from .motion import source_time
from .render.compositor import Compositor, media_path
from .tracks import media_time

MAX_FRAMES = 24
TPS = timebase.TICKS_PER_SECOND
SCOPE_PROPERTIES = {
    "start": {"type": ["string", "integer"], "description": "Inclusive sequence time (e.g. '00:00:06:14', '194f', or ticks)"},
    "end": {"type": ["string", "integer"], "description": "Exclusive sequence time"},
    "clip_ids": {"type": "array", "minItems": 1, "maxItems": 24, "items": {"type": "string"},
                 "description": "Restrict the check to these clips; intersects a supplied time range"},
    "boundaries": {"type": "boolean", "description": "Return cut boundary images and source PTS. Defaults to true for a scoped check."},
}


class Scope(Params):
    start: TimeValue | None = None
    end: TimeValue | None = None
    clip_ids: list[str] | None = Field(default=None, min_length=1, max_length=24)
    boundaries: bool = True


def _frame_window(seq, span, selected, report, tpf):
    first, stop = (-(-t // tpf) for t in span)
    last = -(-sequence_end(seq) // tpf)
    edges = {first, stop - 1}
    for tid in seq["video_tracks"]:
        track = seq["tracks"][tid]
        if track["hidden"]:
            continue
        for clip in track["clips"].values():
            if not clip["enabled"] or (selected is not None and clip["id"] not in selected):
                continue
            if clip.get("media_id") or clip.get("sequence_id") or selected is not None:
                for tick in (clip["start"], clip["end"]):
                    frame = -(-tick // tpf)
                    if first <= frame <= stop:
                        edges.add(frame)
    edges.update(p["frame"] for p in report["problems"] if p["kind"] in ("flash", "scene inside"))
    samples = {frame for edge in edges for frame in range(edge - 2, edge + 3) if 0 <= frame < last}
    dense = stop - first <= MAX_FRAMES
    interior = set(range(first, stop)) if dense else set()
    # Keep every in-range frame for a short request; use spare slots for its neighbours.
    frames = sorted(sorted(samples - interior, key=lambda f: (not first <= f < stop, f))[:MAX_FRAMES - len(interior)]
                    + list(interior))
    return frames, len(samples | interior) - len(frames), dense


def _picture_layers(comp, tick):
    for clip in comp.visible_clips(tick):
        child = comp.active.get(clip["id"])
        if child and child.sub:
            for layer in _picture_layers(child.sub, source_time(clip, tick)):
                yield {**layer, "clip_path": [clip["id"], *layer["clip_path"]]}
            continue
        media = comp.doc["media"].get(clip.get("media_id"))
        if not media or not media.get("video"):
            continue
        src = media_time(clip, source_time(clip, tick))
        path = media_path(media)
        yield {"clip_id": clip["id"], "clip_path": [clip["id"]], "name": clip["name"],
               "path": path, "original_path": media.get("path"), "source_ticks": max(0, src),
               "source_pts_seconds": None, "video": media["kind"] == "video",
               "frame_hold": clip.get("freeze") is not None}


def _probe_pts(path, start, end):
    """Read actual decoder PTS in a small window; no nominal source fps arithmetic."""
    cmd = [ffprobe_bin(), "-v", "error", "-select_streams", "v:0", "-read_intervals",
           f"{max(0, start - 0.25):.6f}%{end + 0.5:.6f}", "-show_entries",
           "format=start_time:frame=best_effort_timestamp_time", "-of", "json", path]
    try:
        proc = subprocess.run(cmd, capture_output=True, timeout=15, check=True, **NO_WINDOW)
        data = json.loads(proc.stdout)
        origin = float(data.get("format", {}).get("start_time", 0))
        pts = sorted({float(f["best_effort_timestamp_time"]) for f in data.get("frames", ())
                      if "best_effort_timestamp_time" in f})
        return pts, origin
    except (OSError, ValueError, subprocess.SubprocessError):
        return [], 0


def _attach_pts(rows):
    by_path = {}
    for row in rows:
        for layer in row["picture_layers"]:
            if layer["video"] and layer["path"]:
                by_path.setdefault(layer["path"], []).append(layer)
    for path, layers in by_path.items():
        layers.sort(key=lambda layer: layer["source_ticks"])
        first = 0
        while first < len(layers):
            start = layers[first]["source_ticks"] / TPS
            stop = first + 1
            while stop < len(layers) and layers[stop]["source_ticks"] / TPS <= start + 1:
                stop += 1
            pts, origin = _probe_pts(path, start, layers[stop - 1]["source_ticks"] / TPS)
            for layer in layers[first:stop]:
                target = origin + layer["source_ticks"] / TPS
                # ffprobe prints microsecond timestamps. Frame Hold uses a forward seek.
                index = (bisect_left(pts, target - 0.0000005) if layer["frame_hold"]
                         else bisect_right(pts, target + 0.0000005) - 1)
                if 0 <= index < len(pts):
                    layer["source_pts_seconds"] = pts[index]
            first = stop


def scoped_check(engine, args):
    try:
        opts = Scope.model_validate({k: v for k, v in args.items() if k in SCOPE_PROPERTIES})
    except ValidationError as exc:
        raise CommandError("BAD_PARAMS", str(exc)) from exc
    if opts.boundaries and opts.start is None and opts.end is None and not opts.clip_ids:
        raise CommandError("BAD_PARAMS", "provide start/end or clip_ids to inspect cut boundaries")
    snapshot = engine.dispatch("snapshot", {})
    doc = snapshot["document"]
    seq = seq_of(doc, args.get("sequence_id"))
    settings = seq["settings"]
    fps = settings["fps_num"], settings["fps_den"]
    tpf = timebase.ticks_per_frame(*fps)
    clip_ids = set(opts.clip_ids) if opts.clip_ids else None
    clips = [c for t in seq["tracks"].values() for c in t["clips"].values()
             if clip_ids is not None and c["id"] in clip_ids]
    if clip_ids is not None and len(clips) != len(clip_ids):
        raise CommandError("NO_CLIP", "one or more clip_ids are missing from the requested sequence")
    duration = sequence_end(seq)
    start = resolve_time(opts.start, settings) if opts.start is not None else min((c["start"] for c in clips), default=0)
    end = resolve_time(opts.end, settings) if opts.end is not None else max((c["end"] for c in clips), default=duration)
    if not 0 <= start < end <= duration or -(-start // tpf) >= -(-end // tpf):
        raise CommandError("BAD_PARAMS", "edit_check scope must include at least one frame inside the sequence")
    if clip_ids and not any(c["start"] < end and start < c["end"] for c in clips):
        raise CommandError("BAD_PARAMS", "none of the requested clips intersects the time range")
    span = start, end
    report = shorts_check.check(doc, seq, span=span, clip_ids=clip_ids,
                                use_db=args.get("use_db", True), profile=args.get("profile", "longform"))
    scope = {"start_ticks": start, "end_ticks_exclusive": end, "clip_ids": sorted(clip_ids or ())}
    meta = {**report, "project_path": snapshot.get("path"), "version": snapshot["version"],
            "sequence_id": seq["id"], "scope": scope}
    if args.get("format", "text") == "text":
        meta["report"] = shorts_check.render(report)
    if not opts.boundaries:
        return meta

    frames, omitted, dense = _frame_window(seq, span, clip_ids, report, tpf)
    rows, images, warnings = [], [], []
    comp = Compositor(doc, seq["id"], warnings.append)
    try:
        for frame in frames:
            tick = frame * tpf
            img = comp.frame(tick).convert("RGB")
            img.thumbnail((960, 960))
            images.append(img)
            rows.append({"frame": frame, "ticks": tick, "timecode": timebase.timecode(tick, *fps),
                         "in_scope": start <= tick < end, "picture_layers": list(_picture_layers(comp, tick))})
    finally:
        comp.close()
    _attach_pts(rows)
    for row in rows:
        layer = row["picture_layers"][-1] if row["picture_layers"] else None
        source = (f" | {layer['clip_id'][:8]} src PTS {layer['source_pts_seconds']}"
                  if layer else "")
        row["label"] = f"{row['timecode']} | {row['frame']}f{source}"
    return evidence(images, rows, {**meta, "domain": "sequence", "render_warnings": warnings,
        "coverage": "consecutive_scope" if dense else "boundary_samples",
        "omitted_candidate_frames": omitted,
        "source_pts_basis": "Original decoded presentation times from ffprobe at the mapped source time; "
                            "proxy path is shown when used. Null indicates unavailable PTS. "
                            "PTS lookup and composite raster are separate evidence."})
