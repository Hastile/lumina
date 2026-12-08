"""Small, scoped edit views. Never include acoustic character timing by default."""
from __future__ import annotations

import copy
import hashlib
import json
from typing import Literal

from pydantic import Field, model_validator

from .commands.project import seq_of
from .commands.registry import CommandError, Params, TimeValue, resolve_time
from .tracks import STYLE_FIELDS, clip_graphic


class EditQuery(Params):
    sequence_id: str | None = None
    project_key: str | None = Field(default=None, description="read an open reference project without activating it")
    clip_ids: list[str] | None = Field(default=None, min_length=1, max_length=200)
    allow_missing: bool = Field(default=False, description="return surviving clips and missing_clip_ids when requested IDs are stale")
    track_ids: list[str] | None = Field(default=None, min_length=1)
    text_contains: str | None = Field(default=None, min_length=1)
    kind: Literal["all", "text", "caption", "graphic", "media"] = "all"
    at: TimeValue | None = None
    start: TimeValue | None = None
    end: TimeValue | None = None
    include: list[Literal["text", "style", "effects", "motion", "audio", "keyframes"]] = Field(default_factory=lambda: ["text", "style"])
    limit: int = Field(default=50, ge=1, le=200)
    offset: int = Field(default=0, ge=0)

    @model_validator(mode="after")
    def valid_range(self):
        if self.at is not None and (self.start is not None or self.end is not None):
            raise ValueError("use at or start/end, not both")
        return self


def clip_revision(clip: dict, track: dict) -> str:
    """A scoped concurrency guard: unrelated clips/playhead changes don't invalidate it."""
    data = [clip, {k: track.get(k) for k in ("id", "locked", "hidden", "muted", "caption_style", "effects")}]
    return hashlib.sha256(json.dumps(data, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()[:24]


def _kind(clip: dict) -> str:
    return "caption" if clip.get("caption") else "graphic" if clip.get("graphic") else "media"


def clip_view(clip: dict, track: dict, label: str, settings: dict, include: list[str]) -> dict:
    frame = 254_016_000_000 * settings["fps_den"] / settings["fps_num"]
    out = {"id": clip["id"], "track_id": track["id"], "track": label, "name": clip["name"],
           "kind": _kind(clip), "start_frame": round(clip["start"] / frame), "end_frame": round(clip["end"] / frame),
           "enabled": clip.get("enabled", True), "locked": track.get("locked", False),
           "revision": clip_revision(clip, track)}
    if clip.get("caption") is not None:
        out["transform_scope"] = "caption_track"
    graphic = clip_graphic(clip, track)
    if graphic and ("text" in include or "style" in include):
        layers = []
        for layer in graphic.get("layers", []):
            if layer.get("type", "text") != "text":
                continue
            item = {"id": layer["id"], "visible": layer.get("visible", True)}
            if "text" in include:
                item["text"] = layer.get("text", "")
            if "style" in include:
                item["style"] = {k: copy.deepcopy(layer[k]) for k in STYLE_FIELDS if k in layer}
                if layer.get("runs"):
                    item["runs"] = copy.deepcopy(layer["runs"])
            layers.append(item)
        out["layers"] = layers
    if "effects" in include:
        out["effects"] = copy.deepcopy(clip.get("effects", []))
        out["track_effects"] = copy.deepcopy(track.get("effects", []))
    if "motion" in include:
        out.update({k: copy.deepcopy(clip.get(k)) for k in ("motion", "opacity", "speed", "source_in", "freeze")})
    if "audio" in include:
        out.update({k: copy.deepcopy(clip.get(k)) for k in ("volume_db", "gain_db", "audio_tag", "muted", "auto_match")})
    if "keyframes" in include:
        out["keyframes"] = copy.deepcopy(clip.get("keyframes", {}))
    return out


def edit_context(doc: dict, query: EditQuery) -> dict:
    seq = seq_of(doc, query.sequence_id)
    settings = seq["settings"]
    labels = {tid: f"{prefix}{i + 1}" for prefix, key in (("V", "video_tracks"), ("A", "audio_tracks"))
              for i, tid in enumerate(seq[key])}
    unknown = set(query.track_ids or []) - labels.keys()
    if unknown:
        raise CommandError("NO_TRACK", f"tracks not in sequence: {', '.join(sorted(unknown))}")
    indexed = {c["id"]: (t, c) for t in seq["tracks"].values() for c in t["clips"].values()}
    missing = set(query.clip_ids or []) - indexed.keys()
    if missing and not query.allow_missing:
        raise CommandError("NO_CLIP", f"clips not in sequence: {', '.join(sorted(missing))}",
                           missing_clip_ids=sorted(missing), sequence_id=seq["id"])
    at = resolve_time(query.at, settings) if query.at is not None else None
    if not any((query.clip_ids, query.track_ids, query.text_contains, query.kind != "all",
                query.start is not None, query.end is not None, at is not None)):
        at = seq["playhead"]
    start = resolve_time(query.start, settings) if query.start is not None else None
    end = resolve_time(query.end, settings) if query.end is not None else None
    if start is not None and end is not None and end <= start:
        raise CommandError("BAD_RANGE", "end must be after start")
    matches = []
    for tid in labels:
        if query.track_ids and tid not in query.track_ids:
            continue
        track = seq["tracks"][tid]
        for clip in sorted(track["clips"].values(), key=lambda c: (c["start"], c["id"])):
            if query.clip_ids and clip["id"] not in query.clip_ids:
                continue
            kind = _kind(clip)
            if query.kind != "all" and not (kind == query.kind or query.kind == "text" and kind in ("caption", "graphic")):
                continue
            if at is not None and not clip["start"] <= at < clip["end"]:
                continue
            if start is not None and clip["end"] <= start or end is not None and clip["start"] >= end:
                continue
            if query.text_contains:
                graphic = clip_graphic(clip, track) or {}
                text = "\n".join(l.get("text", "") for l in graphic.get("layers", []))
                if query.text_contains.casefold() not in text.casefold():
                    continue
            matches.append((track, clip))
    page = matches[query.offset:query.offset + query.limit]
    more = query.offset + len(page) < len(matches)
    return {"sequence_id": seq["id"], "sequence_name": seq["name"], "settings": copy.deepcopy(settings),
            "total": len(matches), "next_offset": query.offset + len(page) if more else None,
            **({"missing_clip_ids": sorted(missing)} if query.allow_missing else {}),
            "clips": [clip_view(c, t, labels[t["id"]], settings, query.include) for t, c in page]}
