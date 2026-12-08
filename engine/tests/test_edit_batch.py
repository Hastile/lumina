import copy
import json

import pytest

from lumina.commands.batch import SAFE_COMMANDS
from lumina.commands.registry import REGISTRY, CommandError
from lumina.edit_context import EditQuery, edit_context
from lumina.engine import Engine
from lumina.model import validate_project
from lumina.session import Session


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    monkeypatch.setenv("LUMINA_HOME", str(tmp_path / "home"))
    monkeypatch.setenv("LUMINA_CACHE", str(tmp_path / "cache"))
    monkeypatch.setenv("LUMINA_SETTINGS", str(tmp_path / "settings.json"))


def setup(count=5):
    session = Session()
    sid = session.execute("sequence.create", {"name": "batch", "settings": {"width": 1080, "height": 1920, "fps_num": 30}})["result"]["sequence_id"]
    ids = []
    for i in range(count):
        result = session.execute("graphic.create_text", {"text": f"원음: 작품 {i}", "at": f"{i * 2}s", "duration": "2s",
                                                         "font_size": 36, "stroke_width": 6, "stroke_color": "#ffffff"})
        ids.append(result["result"]["clip_id"])
    return session, sid, ids


def clip(session, sid, cid):
    return next(c for t in session.doc["sequences"][sid]["tracks"].values() for c in t["clips"].values() if c["id"] == cid)


def test_five_shared_updates_one_publish_one_undo_with_readback():
    s, sid, ids = setup()
    before = copy.deepcopy(s.doc)
    version, history = s.version, len(s.undo_stack)
    events = []
    s.subscribe(events.append)
    context = edit_context(s.doc, EditQuery(text_contains="원음:"))
    result = s.execute("edit.batch", {"sequence_id": sid,
        "expected_clips": {c["id"]: c["revision"] for c in context["clips"]},
        "operations": [{"command": "graphic_set_layer", "clip_ids": ids, "params": {"stroke_width": 3}}]})
    assert result["version"] == version + 1 and len(s.undo_stack) == history + 1
    assert len([e for e in events if e["type"] == "patch"]) == 1
    assert result["result"]["edits"] == 5
    assert all(c["layers"][0]["style"]["stroke_width"] == 3 for c in result["result"]["readback"]["clips"])
    assert all(clip(s, sid, cid)["graphic"]["layers"][0]["font_size"] == 36 for cid in ids)
    validate_project(s.doc)
    s.undo()
    assert s.doc == before
    s.redo()
    assert all(clip(s, sid, cid)["graphic"]["layers"][0]["stroke_width"] == 3 for cid in ids)


def test_semantic_failure_rolls_back_every_edit_without_history_or_events():
    s, sid, ids = setup()
    before, version, history = copy.deepcopy(s.doc), s.version, len(s.undo_stack)
    events = []
    s.subscribe(events.append)
    with pytest.raises(CommandError) as error:
        s.execute("edit.batch", {"operations": [
            {"command": "graphic.set_layer", "params": {"clip_id": ids[0], "text": "changed"}},
            {"command": "graphic.set_layer", "params": {"clip_id": "missing", "stroke_width": 3}},
        ]})
    assert error.value.details["operation"] == 1
    assert s.doc == before and s.version == version and len(s.undo_stack) == history and not events


def test_invalid_later_params_are_validated_before_handlers():
    s, sid, ids = setup()
    before = copy.deepcopy(s.doc)
    with pytest.raises(CommandError) as error:
        s.execute("edit.batch", {"operations": [
            {"command": "graphic.set_layer", "params": {"clip_id": ids[0], "text": "changed"}},
            {"command": "graphic.set_layer", "params": {"clip_id": ids[1], "stroke_width": -1}},
        ]})
    assert error.value.code == "BAD_PARAMS" and error.value.details["operation"] == 1 and s.doc == before


@pytest.mark.parametrize("name", ["edit.batch", "media.import", "clip.prepare_audio_edit", "audio.auto_match", "sequence.set_playhead"])
def test_batch_refuses_io_analysis_nested_and_nonundoable_commands(name):
    s, _, _ = setup()
    with pytest.raises(CommandError) as error:
        s.execute("edit.batch", {"operations": [{"command": name}]})
    assert error.value.code == "NOT_BATCHABLE"


def test_target_revision_protects_user_edits_but_not_unrelated_playhead():
    s, sid, ids = setup()
    old = edit_context(s.doc, EditQuery(clip_ids=[ids[0]]))["clips"][0]["revision"]
    params = {"expected_clips": {ids[0]: old}, "operations": [
        {"command": "graphic.set_layer", "params": {"clip_id": ids[0], "stroke_width": 3}}]}
    s.execute("sequence.set_playhead", {"time": "1s"})
    s.execute("graphic.set_layer", {"clip_id": ids[1], "text": "unrelated manual edit"})
    s.execute("edit.batch", params)
    s.execute("graphic.set_layer", {"clip_id": ids[0], "text": "user correction"})
    before = copy.deepcopy(s.doc)
    with pytest.raises(CommandError) as error:
        s.execute("edit.batch", params)
    assert error.value.code == "STALE_EDIT" and s.doc == before


def test_locked_track_and_track_style_invalidate_guard():
    s, sid, ids = setup()
    row = edit_context(s.doc, EditQuery(clip_ids=[ids[0]]))["clips"][0]
    s.execute("track.set", {"track_id": row["track_id"], "locked": True})
    before = copy.deepcopy(s.doc)
    with pytest.raises(CommandError) as error:
        s.execute("edit.batch", {"expected_clips": {ids[0]: row["revision"]}, "operations": [
            {"command": "graphic.set_layer", "params": {"clip_id": ids[0], "stroke_width": 3}}]})
    assert error.value.code == "STALE_EDIT" and s.doc == before
    with pytest.raises(CommandError):
        s.execute("edit.batch", {"operations": [{"command": "graphic.set_layer", "params": {"clip_id": ids[0], "stroke_width": 3}}]})
    assert s.doc == before


def test_distinct_text_nullable_style_and_removal_readback():
    s, sid, ids = setup()
    result = s.execute("edit.batch", {"operations": [
        {"command": "graphic.set_layer", "params": {"clip_id": ids[0], "text": "작품 · 캐릭터", "stroke_color": None}},
        {"command": "graphic.set_layer", "params": {"clip_id": ids[1], "text": "다른 작품 · 캐릭터"}},
        {"command": "clip.remove", "params": {"clip_ids": [ids[2]], "ripple": False}},
    ]})["result"]
    assert result["removed_clip_ids"] == [ids[2]]
    assert clip(s, sid, ids[0])["graphic"]["layers"][0]["stroke_color"] is None
    assert {c["id"] for c in result["readback"]["clips"]} == {ids[0], ids[1]}


def test_context_defaults_to_playhead_and_filters_boundaries_pagination():
    s, sid, ids = setup()
    assert [c["id"] for c in edit_context(s.doc, EditQuery())["clips"]] == [ids[0]]
    assert [c["id"] for c in edit_context(s.doc, EditQuery(at="2s"))["clips"]] == [ids[1]]
    assert [c["id"] for c in edit_context(s.doc, EditQuery(start="2s", end="4s"))["clips"]] == [ids[1]]
    first = edit_context(s.doc, EditQuery(text_contains="원음", limit=2))
    assert first["total"] == 5 and first["next_offset"] == 2
    second = edit_context(s.doc, EditQuery(text_contains="원음", limit=3, offset=2))
    assert second["next_offset"] is None and len(second["clips"]) == 3
    with pytest.raises(CommandError):
        edit_context(s.doc, EditQuery(track_ids=["missing"]))
    with pytest.raises(CommandError):
        edit_context(s.doc, EditQuery(clip_ids=["missing"]))


def test_caption_effective_style_without_acoustic_timing():
    s, sid, _ = setup()
    cid = s.execute("caption.add", {"text": "말하는 자막", "at": "0s", "duration": "1s"})["result"]["clip_id"]
    s.execute("caption.set", {"clip_id": cid, "style": {"font_family": "산돌제비B", "font_size": 100}})
    raw = clip(s, sid, cid)
    raw["caption"]["timing"] = {"chars": [{"offset": n, "start": n, "end": n + 1} for n in range(100)]}
    view = edit_context(s.doc, EditQuery(kind="caption"))
    layer = view["clips"][0]["layers"][0]
    assert layer["style"]["font_family"] == "산돌제비B" and layer["style"]["font_size"] == 100
    assert "position" in layer["style"] and "chars" not in json.dumps(view)
    assert len(json.dumps(view)) < len(json.dumps(raw)) / 2


def test_read_reference_without_switching_active_project():
    e = Engine(run_jobs=False)
    try:
        e.dispatch("execute", {"name": "sequence.create", "params": {"name": "reference"}})
        e.dispatch("execute", {"name": "graphic.create_text", "params": {"text": "reference style"}})
        reference = e.active
        e.dispatch("project.new", {"name": "working"})
        working = e.active
        result = e.dispatch("edit.context", {"project_key": reference, "kind": "text"})
        assert e.active == working and result["project_key"] == reference
        assert result["clips"][0]["layers"][0]["text"] == "reference style"
    finally:
        e._stop.set()
        e.jobs.pool.shutdown(wait=False, cancel_futures=True)


def test_allowlist_and_tool_discovery_profiles():
    from lumina.mcp_server import build_tools, compact_project_result, describe_tools

    assert SAFE_COMMANDS <= REGISTRY.commands.keys()
    assert all(REGISTRY.get(n).undoable for n in SAFE_COMMANDS)
    tools = describe_tools({"names": ["graphic_set_layer"]})["tools"]
    assert tools[0]["batchable"] and "clip_id" in tools[0]["input_schema"]["properties"]
    assert not any("input_schema" in t for t in describe_tools({"query": "graphic_set"})["tools"])
    assert {"get_edit_context", "edit_batch", "describe_tools"} <= {t.name for t in build_tools("editing")}
    s, sid, _ = setup()
    result = compact_project_result(s.snapshot())
    assert "document" not in result and result["active_sequence_id"] == sid
    assert len(json.dumps(result)) < len(json.dumps(s.snapshot())) / 5
