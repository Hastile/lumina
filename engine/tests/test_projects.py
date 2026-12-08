"""Several open projects, closing with unsaved changes, and the media cache."""

import os
import time

import pytest

from lumina import media_cache
from lumina.commands.registry import CommandError
from lumina.engine import Engine

from .test_session import FakeServices


@pytest.fixture(autouse=True)
def _isolated_cache(tmp_path, monkeypatch):
    monkeypatch.setenv("LUMINA_SETTINGS", str(tmp_path / "settings.json"))
    monkeypatch.delenv("LUMINA_CACHE", raising=False)
    monkeypatch.setattr(media_cache, "default_root", lambda: tmp_path / "cache")


def make():
    e = Engine(services=FakeServices(), run_jobs=False)
    events = []
    e.subscribe(events.append)
    return e, events


def ex(e, name, params=None):
    return e.dispatch("execute", {"name": name, "params": params or {}})["result"]


def test_probe_cache_isolated_and_invalidated(tmp_path, monkeypatch):
    from lumina.media import probe as media_probe

    path = tmp_path / "sample.wav"
    path.write_bytes(b"first")
    calls = []

    def read_stream(filename):
        calls.append(filename)
        return {"streams": [{"codec_type": "audio", "channels": 2}]}

    monkeypatch.setattr(media_probe, "run_ffprobe", read_stream)
    media_probe.probe(str(path))["audio"]["channels"] = 1
    assert media_probe.probe(str(path))["audio"]["channels"] == 2
    path.write_bytes(b"changed file")
    assert media_probe.probe(str(path))["audio"]["channels"] == 2
    assert calls == [str(path), str(path)]


def test_import_preserves_duplicates_order_and_partial_errors(monkeypatch):
    calls = []
    original = FakeServices.probe

    def counted(services, path):
        calls.append(path)
        if path == "bad":
            raise ValueError("invalid media")
        return original(services, path)

    monkeypatch.setattr(FakeServices, "probe", counted)
    engine, _ = make()
    result = ex(engine, "media.import", {"paths": ["a.wav", "bad", "b.png", "a.wav"]})
    media = [engine.session.doc["media"][item] for item in result["media_ids"]]
    assert sorted(calls) == ["a.wav", "b.png", "bad"]
    assert [item["name"] for item in media] == ["a.wav", "b.png", "a.wav"]
    assert media[0]["id"] != media[2]["id"]
    assert media[0]["audio"] is not media[2]["audio"]
    assert result["errors"] == [{"path": "bad", "error": "invalid media"}]


def test_new_reuses_the_blank_project_then_adds(tmp_path):
    e, events = make()
    e.dispatch("project.new", {"name": "A"})
    assert [p["name"] for p in e.dispatch("project.list")] == ["A"]
    ex(e, "sequence.create", {"name": "S"})
    e.dispatch("project.new", {"name": "B"})
    lst = e.dispatch("project.list")
    assert [p["name"] for p in lst] == ["A", "B"]
    assert lst[1]["active"] and lst[0]["dirty"]
    assert e.session.doc["name"] == "B" and not e.session.doc["sequences"]
    assert events[-1]["type"] == "projects"
    assert any(ev["type"] == "reset" and ev["document"]["name"] == "B" for ev in events)
    # switching back shows A's document again
    e.dispatch("project.activate", {"key": lst[0]["key"]})
    assert e.session.doc["name"] == "A" and e.session.doc["sequences"]


def test_new_project_from_a_template_copies_it_and_leaves_it_alone(tmp_path):
    e, _ = make()
    tpl = tmp_path / "channel.lumina"
    e.dispatch("project.new", {"name": "channel"})
    ex(e, "sequence.create", {"name": "Shorts"})
    e.dispatch("project.save", {"path": str(tpl)})
    before = tpl.read_bytes()
    e.dispatch("project.new", {"name": "ep1", "template": str(tpl)})
    assert e.session.doc["name"] == "ep1" and e.session.path is None
    assert [q["name"] for q in e.session.doc["sequences"].values()] == ["Shorts"]
    ex(e, "sequence.create", {"name": "More"})
    with pytest.raises(CommandError):
        e.dispatch("project.save", {})  # never saved: it needs a path of its own
    e.dispatch("project.save", {"path": str(tmp_path / "ep1.lumina")})
    assert tpl.read_bytes() == before
    with pytest.raises(CommandError):
        e.dispatch("project.new", {"name": "x", "template": str(tmp_path / "missing.lumina")})


def test_events_of_background_projects_are_not_forwarded():
    e, events = make()
    e.dispatch("project.new", {"name": "A"})
    a = e.active
    ex(e, "sequence.create", {"name": "S"})
    e.dispatch("project.new", {"name": "B"})
    n = len(events)
    e.projects[a].execute("sequence.create", {"name": "T"})
    assert all(ev["type"] != "patch" for ev in events[n:])


def test_close_refuses_unsaved_until_discarded(tmp_path):
    e, _ = make()
    e.dispatch("project.new", {"name": "A"})
    ex(e, "sequence.create", {"name": "S"})
    with pytest.raises(CommandError) as err:
        e.dispatch("project.close", {})
    assert err.value.code == "UNSAVED"
    e.dispatch("project.close", {"discard": True})
    lst = e.dispatch("project.list")
    assert len(lst) == 1 and lst[0]["name"] == "Untitled" and not lst[0]["dirty"]


def test_close_saved_project_and_open_dedupes(tmp_path):
    e, _ = make()
    e.dispatch("project.new", {"name": "A"})
    ex(e, "sequence.create", {"name": "S"})
    path = str(tmp_path / "a.lumina")
    e.dispatch("project.save", {"path": path})
    e.dispatch("project.new", {"name": "B"})
    e.dispatch("project.open", {"path": path})  # already open: brought to front, not opened twice
    assert len(e.dispatch("project.list")) == 2 and e.session.doc["name"] == "A"
    e.dispatch("project.close", {})
    assert [p["name"] for p in e.dispatch("project.list")] == ["B"]
    e.dispatch("project.open", {"path": path})
    assert [p["name"] for p in e.dispatch("project.list")] == ["B", "a"]  # a saved project is named by its file


def test_discarding_drops_the_recovery_log(tmp_path):
    e, _ = make()
    e.dispatch("project.new", {"name": "A"})
    path = str(tmp_path / "a.lumina")
    e.dispatch("project.save", {"path": path})
    ex(e, "sequence.create", {"name": "S"})
    assert os.path.exists(path + ".oplog")
    e.dispatch("project.close", {"discard": True})
    assert not os.path.exists(path + ".oplog")
    e.dispatch("project.open", {"path": path})
    assert not e.session.doc["sequences"]


def test_close_all_lists_every_unsaved_project():
    e, _ = make()
    e.dispatch("project.new", {"name": "A"})
    ex(e, "sequence.create", {"name": "S"})
    e.dispatch("project.new", {"name": "B"})
    ex(e, "sequence.create", {"name": "S"})
    e.dispatch("project.new", {"name": "C"})
    with pytest.raises(CommandError) as err:
        e.dispatch("project.close_all", {})
    assert err.value.details["names"] == ["A", "B"]
    e.dispatch("project.close_all", {"discard": True})
    assert [p["name"] for p in e.dispatch("project.list")] == ["Untitled"]


def _fill(mid, age_days=0.0, size=1000):
    d = media_cache.root() / mid
    d.mkdir(parents=True, exist_ok=True)
    f = d / "thumb.jpg"
    f.write_bytes(b"x" * size)
    t = time.time() - age_days * 86400
    os.utime(f, (t, t))
    os.utime(d, (t, t))
    return f


def test_cache_info_and_clean_unused():
    e, _ = make()
    e.dispatch("project.new", {"name": "A"})
    mid = ex(e, "media.import", {"paths": ["a.mp4"]})["media_ids"][0]
    thumb = _fill(mid)
    ex(e, "media.set_derived", {"media_id": mid, "thumbnail_path": str(thumb)})
    _fill("gone1")
    _fill("gone2", size=500)
    info = e.dispatch("cache.info")
    assert info["items"] == 3 and info["bytes"] == 2500 and info["used_items"] == 1
    res = e.dispatch("cache.clean", {"mode": "unused"})
    assert sorted(res["removed_media"]) == ["gone1", "gone2"] and res["freed_bytes"] == 1500
    assert thumb.exists() and e.session.doc["media"][mid]["thumbnail_path"] == str(thumb)
    # cleaning everything forgets the open project's generated files too
    e.dispatch("cache.clean", {"mode": "all"})
    assert not thumb.exists() and e.session.doc["media"][mid]["thumbnail_path"] is None


def test_cache_clean_older_and_settings(tmp_path):
    e, _ = make()
    _fill("old", age_days=40)
    _fill("new", age_days=1)
    res = e.dispatch("cache.clean", {"mode": "older", "days": 30})
    assert res["removed_media"] == ["old"]
    with pytest.raises(CommandError):
        e.dispatch("cache.clean", {"mode": "older"})
    out = e.dispatch("cache.settings", {"cache_dir": str(tmp_path / "elsewhere"), "auto_clean_days": 7})
    assert out["root"] == str(tmp_path / "elsewhere") and media_cache.settings()["auto_clean_days"] == 7
    assert e.dispatch("cache.info")["items"] == 0
    # auto clean runs when the engine starts
    _fill("stale", age_days=10)
    Engine(services=FakeServices(), run_jobs=False)
    assert not (media_cache.root() / "stale").exists()


def test_get_clips_returns_every_property():
    e, _ = make()
    e.dispatch("project.new", {"name": "A"})
    mid = ex(e, "media.import", {"paths": ["a.mp4"]})["media_ids"][0]
    sid = ex(e, "sequence.create", {"name": "S"})["sequence_id"]
    vid = ex(e, "clip.place", {"media_id": mid, "at": 0})["video_clip_id"]
    ex(e, "clip.set_property", {"clip_id": vid, "prop": "scale", "value": 150})
    got = e.dispatch("clip.get", {"clip_ids": [vid]})
    assert got["sequence_id"] == sid and len(got["clips"]) == 1
    c = got["clips"][0]
    assert c["track"] == "V1" and c["motion"]["scale"] == 150 and "effects" in c and c["start"]["seconds"] == 0
    assert len(e.dispatch("clip.get", {})["clips"]) == 2  # video and its linked audio
    with pytest.raises(CommandError):
        e.dispatch("clip.get", {"clip_ids": ["nope"]})
