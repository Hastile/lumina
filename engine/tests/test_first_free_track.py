import copy

import pytest

from lumina.commands.registry import CommandError
from .test_session import make, clips


def place(s, media, **params):
    return s.execute("clip.place", {"media_id": media, "at": 0, "source_out": "2s", "take_video": False,
                                    "track_policy": "first_free_existing", **params})["result"]


def test_first_free_uses_a1_then_a2_then_a3_without_creating_tracks():
    s, sid, (_, _, audio, _) = make()
    seq = s.doc["sequences"][sid]
    tracks = copy.deepcopy(seq["audio_tracks"])
    # Neither dictionary order, custom names nor targeted/source-patched tracks decide placement.
    seq["tracks"] = dict(reversed(list(seq["tracks"].items())))
    for i, tid in enumerate(tracks):
        seq["tracks"][tid].update(name=f"other {9-i}", targeted=i == 2)
    seq["source_audio_track"] = ""
    for i in range(3):
        result = place(s, audio)
        assert clips(s, sid, "audio", i)[0]["id"] == result["audio_clip_id"]
        assert result["covered"] == [] and seq["audio_tracks"] == tracks
    before = copy.deepcopy(s.doc)
    with pytest.raises(CommandError) as error:
        place(s, audio)
    assert error.value.code == "NO_FREE_TRACK" and s.doc == before
    s.undo()
    assert not clips(s, sid, "audio", 2) and len(clips(s, sid, "audio", 1)) == 1


def test_entire_duration_checked_and_touching_boundary_is_free():
    s, sid, (_, _, audio, _) = make()
    seq = s.doc["sequences"][sid]
    s.execute("clip.place", {"media_id": audio, "at": "1s", "source_out": "1s", "take_video": False})
    # A1 is free at the start, but not for the entire new clip.
    place(s, audio)
    assert len(clips(s, sid, "audio", 0)) == 1 and len(clips(s, sid, "audio", 1)) == 1
    place(s, audio, at="2s")
    assert len(clips(s, sid, "audio", 0)) == 2
    assert len(seq["audio_tracks"]) == 3


def test_locked_tracks_are_skipped_without_unlocking():
    s, sid, (_, _, audio, _) = make()
    seq = s.doc["sequences"][sid]
    seq["tracks"][seq["audio_tracks"][0]]["locked"] = True
    place(s, audio)
    assert not clips(s, sid, "audio", 0) and len(clips(s, sid, "audio", 1)) == 1


@pytest.mark.parametrize("extra", [{"mode": "insert"}, {"audio_track_id": "somewhere"}])
def test_free_policy_rejects_overriding_track_or_rippling(extra):
    s, _, (_, _, audio, _) = make()
    before = copy.deepcopy(s.doc)
    with pytest.raises(CommandError) as error:
        place(s, audio, **extra)
    assert error.value.code == "BAD_PARAMS" and s.doc == before


def test_video_and_audio_targets_are_resolved_before_any_edit():
    s, sid, (video, _, audio, _) = make()
    seq = s.doc["sequences"][sid]
    for tid in seq["audio_tracks"]:
        s.execute("clip.place", {"media_id": audio, "at": 0, "source_out": "2s", "audio_track_id": tid})
    before = copy.deepcopy(s.doc)
    with pytest.raises(CommandError):
        place(s, video, take_video=True)
    assert s.doc == before and not clips(s, sid)


def test_template_policy_uses_existing_video_track_without_overwrite_or_creation(monkeypatch):
    s, sid, _ = make()
    seq = s.doc["sequences"][sid]
    s.doc["assets"]["template"] = {"id": "template", "kind": "template", "path": "unused.mogrt", "name": "Test"}
    # Fake only the parser; the real asset and graphic placement commands still run.
    monkeypatch.setattr("lumina.io.aep.read_mogrt", lambda p: {"layers": [{"name": "text"}]})
    monkeypatch.setattr("lumina.io.prproj._mogrt_layers", lambda *a: [])
    for tid in seq["video_tracks"]:
        result = s.execute("asset.place", {"asset_id": "template", "at": 0, "track_policy": "first_free_existing"})["result"]
        assert result["track_id"] == tid
    before = copy.deepcopy(s.doc)
    with pytest.raises(CommandError) as error:
        s.execute("asset.place", {"asset_id": "template", "at": 0, "track_policy": "first_free_existing"})
    assert error.value.code == "NO_FREE_TRACK" and s.doc == before
