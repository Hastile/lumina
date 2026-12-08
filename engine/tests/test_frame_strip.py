from PIL import Image

from lumina import frame_strip
from lumina.session import Session


class FakeEngine:
    def __init__(self):
        session = Session()
        session.execute("sequence.create", {"name": "Test", "settings": {"width": 1080, "height": 1920}})
        self.doc = session.doc

    def dispatch(self, method, params):
        assert method == "snapshot"
        return {"document": self.doc}


def test_frames_are_tiled_in_order_and_reused_until_inputs_change(tmp_path, monkeypatch):
    calls = []

    class FakeCompositor:
        def __init__(self, doc, sid, warn):
            pass

        def frame(self, tick):
            calls.append(tick)
            return Image.new("RGB", (108, 192))

        def close(self):
            pass

    monkeypatch.setattr(frame_strip, "Compositor", FakeCompositor)
    e = FakeEngine()
    path = tmp_path / "input.mp4"
    path.write_bytes(b"first")
    e.doc["media"]["m"] = {"path": str(path)}
    args = {"times": ["2s", "30f", "0f"] * 3, "height": 320}
    data, legend = frame_strip.strip(e, args)
    assert len(calls) == 3
    assert calls == sorted(calls)
    assert legend.startswith("1=00:00:02:00 2=00:00:01:00") and legend.count("=") == 9
    import io
    sheet = Image.open(io.BytesIO(data))
    assert sheet.height == 2 * 320 + 6  # 9 portrait tiles: two rows of up to eight
    assert sheet.width == 8 * 180 + 7 * 6
    assert frame_strip.strip(e, args) == (data, legend)
    assert len(calls) == 3
    e.doc["sequences"][e.doc["active_sequence_id"]]["settings"]["width"] = 1090
    frame_strip.strip(e, args)
    assert len(calls) == 6
    path.write_bytes(b"changed on disk")
    frame_strip.strip(e, args)
    assert len(calls) == 9
