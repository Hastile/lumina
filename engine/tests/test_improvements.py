"""Regression & feature tests for engine/MCP improvements, Blend Modes, and Opacity Masks."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from lumina import client, shorts_check
from lumina.commands.registry import CommandError
from lumina.engine import Engine
from lumina.render.compositor import Compositor
from lumina.timebase import TICKS_PER_SECOND as SEC

from .test_session import FakeServices


def _make_engine(tmp_path: Path) -> Engine:
    eng = Engine(run_jobs=False)
    eng.session.services = FakeServices()
    return eng


def _save_solid_png(path: Path, color: tuple[int, int, int, int], size: tuple[int, int] = (64, 64)) -> Path:
    Image.new("RGBA", size, color).save(path)
    return path


def test_shorts_check_handles_non_caption_clip_on_caption_track(tmp_path):
    eng = _make_engine(tmp_path)
    seq_id = eng.dispatch("execute", {"name": "sequence.create", "params": {"name": "S1", "settings": {"width": 1080, "height": 1920, "fps_num": 30}}})["result"]["sequence_id"]
    ct = eng.dispatch("execute", {"name": "caption.add_track", "params": {"sequence_id": seq_id}})["result"]["track_id"]
    eng.dispatch("execute", {"name": "caption.add", "params": {"sequence_id": seq_id, "track_id": ct, "at": "0s", "duration": "2s", "text": "첫 자막"}})
    # Inject a stray non-caption graphic clip onto the caption track (as imported from Premiere)
    doc = eng.session.doc
    doc["sequences"][seq_id]["tracks"][ct]["clips"]["stray-graphic"] = {
        "id": "stray-graphic",
        "media_id": None,
        "sequence_id": None,
        "name": "Stray Graphic",
        "start": 0,
        "end": SEC,
        "source_in": 0,
        "speed": 1.0,
        "enabled": True,
        "link_id": None,
        "label": "iris",
        "opacity": 100.0,
        "blend_mode": "normal",
        "mask": None,
        "volume_db": 0.0,
        "gain_db": 0.0,
        "audio_tag": None,
        "muted": False,
        "auto_match": None,
        "motion": {"position": None, "scale": 100.0, "scale_width": 100.0, "uniform": True, "rotation": 0.0, "anchor": None,
                   "crop_left": 0.0, "crop_top": 0.0, "crop_right": 0.0, "crop_bottom": 0.0},
        "keyframes": {},
        "graphic": {"layers": []},
        "caption": None,
        "effects": [],
        "freeze": None,
        "adjustment": False,
    }
    report = shorts_check.check(doc, doc["sequences"][seq_id], use_db=False)
    assert any(p["kind"] == "caption track" and "Stray Graphic" in p["msg"] for p in report["problems"])


def test_shorts_place_sfx_by_media_id_applies_epic_hit_preroll(tmp_path):
    eng = _make_engine(tmp_path)
    sfx_path = tmp_path / "KF - Epic Hit - 3.mp3"
    sfx_path.write_bytes(b"fake-audio")
    media_id = eng.dispatch("execute", {"name": "media.import", "params": {"paths": [str(sfx_path)]}})["result"]["media_ids"][0]
    seq_id = eng.dispatch("execute", {"name": "sequence.create", "params": {"name": "S1", "settings": {"width": 1080, "height": 1920, "fps_num": 30}}})["result"]["sequence_id"]
    eng.dispatch("execute", {"name": "track.add", "params": {"sequence_id": seq_id, "kind": "audio"}})
    eng.dispatch("execute", {"name": "track.add", "params": {"sequence_id": seq_id, "kind": "audio"}})
    # Cue at 2.0s (frame 60); Epic Hit should pre-roll by 21 frames at 30fps (frame 39) and land on A3
    res = eng.dispatch("execute", {"name": "shorts.place_sfx", "params": {
        "sequence_id": seq_id,
        "sounds": [{"at": "2s", "sound": media_id}],
        "auto_match": False,
    }})["result"]
    placed = res["sounds"][0]
    assert placed["pre_roll_frames"] == 21
    assert placed["at_frame"] == 60 - 21
    assert placed["track"] == "A3"


def test_gui_engine_project_close_refreshes_target(tmp_path, monkeypatch):
    path = tmp_path / "engine.json"
    monkeypatch.setattr("lumina.server.discovery_path", lambda: path)
    gui = client.LocalEngine(run_jobs=False)
    gui.endpoint = ("127.0.0.1", 1234, "test")
    path.write_text(json.dumps(dict(host="127.0.0.1", port=1234, token="test")))
    monkeypatch.setattr(client, "_remote", lambda: gui if path.exists() else None)
    try:
        p1 = str(tmp_path / "one.lumina")
        p2 = str(tmp_path / "two.lumina")
        gui.dispatch("execute", {"name": "project.rename", "params": {"name": "One"}})
        gui.dispatch("project.save", {"path": p1})
        gui.dispatch("project.new", {"name": "Two"})
        gui.dispatch("project.save", {"path": p2})

        e = client.GuiEngine()
        e.dispatch("editor.ensure")
        assert e.target_path == p2
        e.dispatch("project.close", {})
        assert e.target_path == p1
        # Subsequent edit must not trigger TARGET_CHANGED
        e.dispatch("execute", {"name": "project.rename", "params": {"name": "One Renamed"}})
        assert gui.dispatch("snapshot")["document"]["name"] == "One Renamed"
    finally:
        gui.close()


def test_media_set_derived_does_not_mark_project_dirty(tmp_path):
    eng = _make_engine(tmp_path)
    p = tmp_path / "clip.mp4"
    p.write_bytes(b"fake")
    mid = eng.dispatch("execute", {"name": "media.import", "params": {"paths": [str(p)]}})["result"]["media_ids"][0]
    proj_path = tmp_path / "clean.lumina"
    eng.dispatch("project.save", {"path": str(proj_path)})
    assert not eng.session.dirty
    # Simulate background cache generation recording derived paths
    eng._record_derived(mid, {"thumbnail_path": str(tmp_path / "thumb.jpg"), "waveform_path": str(tmp_path / "wave.bin")})
    assert eng.session.doc["media"][mid]["thumbnail_path"] == str(tmp_path / "thumb.jpg")
    assert not eng.session.dirty
    assert not (tmp_path / "clean.lumina.oplog").exists()
    # Closing a clean project must succeed without force=True
    eng.dispatch("project.close", {})
    projects = eng.dispatch("project.list", {})
    assert not any(p.get("path") == str(proj_path) for p in projects)


def test_project_summary_bin_id_and_filters_and_timeline_filters(tmp_path):
    eng = _make_engine(tmp_path)
    b1 = eng.dispatch("execute", {"name": "bin.create", "params": {"name": "Shorts"}})["result"]["bin_id"]
    b2 = eng.dispatch("execute", {"name": "bin.create", "params": {"name": "BGM"}})["result"]["bin_id"]
    f1 = tmp_path / "alpha.mp4"
    f2 = tmp_path / "beta.mp3"
    f1.write_bytes(b"v")
    f2.write_bytes(b"a")
    m1 = eng.dispatch("execute", {"name": "media.import", "params": {"paths": [str(f1)], "bin_id": b1}})["result"]["media_ids"][0]
    m2 = eng.dispatch("execute", {"name": "media.import", "params": {"paths": [str(f2)], "bin_id": b2}})["result"]["media_ids"][0]
    seq_id = eng.dispatch("execute", {"name": "sequence.create", "params": {"name": "Main", "bin_id": b1}})["result"]["sequence_id"]

    summary = eng.dispatch("project.summary", {})
    assert summary["sequences"][0]["bin_id"] == b1
    assert len(summary["media"]) == 2

    only_b2 = eng.dispatch("project.summary", {"bin_id": b2})
    assert [m["id"] for m in only_b2["media"]] == [m2]
    assert only_b2["media_total"] == 1

    by_query = eng.dispatch("project.summary", {"query": "alpha", "limit": 1})
    assert [m["id"] for m in by_query["media"]] == [m1]

    no_media = eng.dispatch("project.summary", {"include_media": False})
    assert no_media["media"] == [] and no_media["media_total"] == 2

    # Timeline range and track filters
    seq = eng.session.doc["sequences"][seq_id]
    v1 = seq["video_tracks"][0]
    eng.dispatch("execute", {"name": "clip.place", "params": {"sequence_id": seq_id, "media_id": m1, "at": "0s", "source_in": "0s", "source_out": "2s"}})
    eng.dispatch("execute", {"name": "clip.place", "params": {"sequence_id": seq_id, "media_id": m1, "at": "10s", "source_in": "0s", "source_out": "2s"}})
    tl_filtered = eng.dispatch("timeline.state", {"sequence_id": seq_id, "track_ids": [v1], "start": "8s", "end": "15s"})
    assert [t["id"] for t in tl_filtered["video_tracks"]] == [v1]
    assert tl_filtered["audio_tracks"] == []
    assert len(tl_filtered["video_tracks"][0]["clips"]) == 1
    assert tl_filtered["video_tracks"][0]["clips"][0]["start"]["ticks"] == 10 * SEC


def test_edit_batch_supports_project_level_bin_and_sequence_ops(tmp_path):
    eng = _make_engine(tmp_path)
    f1 = tmp_path / "shot.mp4"
    f1.write_bytes(b"v")
    m1 = eng.dispatch("execute", {"name": "media.import", "params": {"paths": [str(f1)]}})["result"]["media_ids"][0]

    # Run bin.create without any sequence in the project
    res = eng.dispatch("execute", {"name": "edit.batch", "params": {
        "operations": [
            {"command": "bin.create", "params": {"name": "TempBin"}},
        ],
    }})["result"]
    assert res["edits"] == 1
    bid = res["results"][0]["result"]["bin_id"]
    assert bid in eng.session.doc["bins"]

    seq_id = eng.dispatch("execute", {"name": "sequence.create", "params": {"name": "OldSeq"}})["result"]["sequence_id"]
    eng.dispatch("execute", {"name": "edit.batch", "params": {
        "operations": [
            {"command": "bin.rename", "params": {"bin_id": bid, "name": "Video"}},
            {"command": "bin.move_items", "params": {"bin_id": bid, "item_ids": [m1, seq_id]}},
            {"command": "sequence.rename", "params": {"sequence_id": seq_id, "name": "NewSeq"}},
        ],
    }})
    assert eng.session.doc["bins"][bid]["name"] == "Video"
    assert eng.session.doc["media"][m1]["bin_id"] == bid
    assert eng.session.doc["sequences"][seq_id]["bin_id"] == bid
    assert eng.session.doc["sequences"][seq_id]["name"] == "NewSeq"

    # One undo reverts all 3 ops atomically
    eng.dispatch("undo", {})
    assert eng.session.doc["bins"][bid]["name"] == "TempBin"
    assert eng.session.doc["sequences"][seq_id]["name"] == "OldSeq"


def test_clip_blend_modes_and_opacity_masks_render(tmp_path):
    eng = _make_engine(tmp_path)
    # Create two 64x64 solid images: gray backdrop (128, 128, 128) and red/cyan overlay (200, 100, 50)
    bg_path = _save_solid_png(tmp_path / "bg.png", (128, 128, 128, 255))
    fg_path = _save_solid_png(tmp_path / "fg.png", (200, 100, 50, 255))

    m_bg = eng.dispatch("execute", {"name": "media.import", "params": {"paths": [str(bg_path)]}})["result"]["media_ids"][0]
    m_fg = eng.dispatch("execute", {"name": "media.import", "params": {"paths": [str(fg_path)]}})["result"]["media_ids"][0]
    # Ensure FakeServices probe size matches 64x64
    for mid in (m_bg, m_fg):
        eng.session.doc["media"][mid]["kind"] = "image"
        eng.session.doc["media"][mid]["video"] = {"width": 64, "height": 64, "fps_num": 30, "fps_den": 1}

    seq_id = eng.dispatch("execute", {"name": "sequence.create", "params": {"name": "Comp", "settings": {"width": 64, "height": 64, "fps_num": 30}}})["result"]["sequence_id"]
    v2 = eng.dispatch("execute", {"name": "track.add", "params": {"sequence_id": seq_id, "kind": "video"}})["result"]["track_id"]
    v1 = eng.session.doc["sequences"][seq_id]["video_tracks"][0]

    eng.dispatch("execute", {"name": "clip.place", "params": {"sequence_id": seq_id, "media_id": m_bg, "video_track_id": v1, "at": "0s"}})
    fg_cid = eng.dispatch("execute", {"name": "clip.place", "params": {"sequence_id": seq_id, "media_id": m_fg, "video_track_id": v2, "at": "0s"}})["result"]["video_clip_id"]

    def sample_center() -> tuple[int, int, int]:
        comp = Compositor(eng.session.doc, seq_id)
        try:
            px = comp.frame(0).getpixel((32, 32))
            return px[:3]
        finally:
            comp.close()

    # Normal: exact foreground color
    assert sample_center() == (200, 100, 50)

    # Multiply: ~ (128*200/255, 128*100/255, 128*50/255) = (100, 50, 25)
    eng.dispatch("execute", {"name": "clip.set", "params": {"sequence_id": seq_id, "clip_ids": [fg_cid], "blend_mode": "multiply"}})
    r, g, b = sample_center()
    assert abs(r - 100) <= 2 and abs(g - 50) <= 2 and abs(b - 25) <= 2

    # Screen: 1 - (1-cb)*(1-cs) -> ~(228, 178, 153)
    eng.dispatch("execute", {"name": "clip.set", "params": {"sequence_id": seq_id, "clip_ids": [fg_cid], "blend_mode": "screen"}})
    r, g, b = sample_center()
    assert abs(r - 228) <= 2 and abs(g - 178) <= 2 and abs(b - 153) <= 2

    # Darken / Lighten / Add / Overlay
    eng.dispatch("execute", {"name": "clip.set", "params": {"sequence_id": seq_id, "clip_ids": [fg_cid], "blend_mode": "darken"}})
    assert sample_center() == (128, 100, 50)

    eng.dispatch("execute", {"name": "clip.set", "params": {"sequence_id": seq_id, "clip_ids": [fg_cid], "blend_mode": "lighten"}})
    assert sample_center() == (200, 128, 128)

    eng.dispatch("execute", {"name": "clip.set", "params": {"sequence_id": seq_id, "clip_ids": [fg_cid], "blend_mode": "add"}})
    assert sample_center() == (255, 228, 178)

    eng.dispatch("execute", {"name": "clip.set", "params": {"sequence_id": seq_id, "clip_ids": [fg_cid], "blend_mode": "overlay"}})
    r, g, b = sample_center()
    assert r > 180 and g < 110 and b < 60

    # Opacity Mask (Rectangle): center inside mask shows fg, corner outside shows bg
    eng.dispatch("execute", {"name": "clip.set", "params": {
        "sequence_id": seq_id,
        "clip_ids": [fg_cid],
        "blend_mode": "normal",
        "mask": {"shape": "rectangle", "x": 0.5, "y": 0.5, "width": 0.5, "height": 0.5, "feather": 0.0, "inverted": False},
    }})
    comp = Compositor(eng.session.doc, seq_id)
    try:
        im = comp.frame(0)
        assert im.getpixel((32, 32))[:3] == (200, 100, 50)
        assert im.getpixel((2, 2))[:3] == (128, 128, 128)
    finally:
        comp.close()

    # Ellipse mask inverted: center shows bg, corner shows fg
    eng.dispatch("execute", {"name": "clip.set", "params": {
        "sequence_id": seq_id,
        "clip_ids": [fg_cid],
        "mask": {"shape": "ellipse", "x": 0.5, "y": 0.5, "width": 0.5, "height": 0.5, "feather": 0.1, "inverted": True},
    }})
    comp = Compositor(eng.session.doc, seq_id)
    try:
        im = comp.frame(0)
        assert im.getpixel((32, 32))[:3] == (128, 128, 128)
        assert im.getpixel((2, 2))[:3] == (200, 100, 50)
        # Boundary pixel should be feathered (between bg 128 and fg 200 on R channel)
        edge_r = im.getpixel((48, 32))[0]
        assert 130 < edge_r < 198
    finally:
        comp.close()

    # Clear mask restores full foreground everywhere
    eng.dispatch("execute", {"name": "clip.set", "params": {"sequence_id": seq_id, "clip_ids": [fg_cid], "clear_mask": True}})
    assert eng.session.doc["sequences"][seq_id]["tracks"][v2]["clips"][fg_cid]["mask"] is None
    comp = Compositor(eng.session.doc, seq_id)
    try:
        assert comp.frame(0).getpixel((2, 2))[:3] == (200, 100, 50)
    finally:
        comp.close()
