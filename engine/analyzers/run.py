"""GPU analyzers for the source DB. Run with this folder's environment:

    uv run --project engine/analyzers python engine/analyzers/run.py <db> [stage ...]

Stages: tagger, embed, speech. Each writes through lumina.sourcedb.db, so the
DB's rules (producer replaces only its rows, rejected facts stay rejected)
hold here too, and records its version in `job` so a rerun skips done media.
"""

from __future__ import annotations

import csv
import argparse
import os
import subprocess
import sqlite3
import sys
from fractions import Fraction
from pathlib import Path

ENGINE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ENGINE))

import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402

from lumina.sourcedb import catalog, db  # noqa: E402
from lumina.sourcedb.ingest import thumb_path  # noqa: E402
from lumina.adb.quiet_process import NO_WINDOW  # noqa: E402
from lumina.media.probe import ffmpeg_bin, run_ffprobe  # noqa: E402
from lumina.timebase import TICKS_PER_SECOND  # noqa: E402

S = TICKS_PER_SECOND
MODELS = Path.home() / ".lumina" / "models"

TAGGER_V = "wd-swinv2-v3@2"
EMBED_V = "siglip2-so400m-384@1"
EMBED_MODEL = "siglip2-so400m-384"
SPEECH_V = "whisper-large-v3@1"

GENERAL_MIN = 0.35
CHARACTER_MIN = 0.85


def todo(con, stage: str, version: str, kinds=("video", "image"), media_ids=None) -> list[sqlite3.Row]:
    q = ",".join("?" * len(kinds))
    return [
        m for m in con.execute(
            f"SELECT * FROM media WHERE kind IN ({q}) AND status != 'dropped' ORDER BY media_id", kinds
        )
        if (media_ids is None or m["media_id"] in media_ids)
        and db.job_version(con, m["media_id"], stage) != version
        and db.job_version(con, m["media_id"], "cuts") is not None
    ]


def cuts_of(con, media_id):
    return con.execute("SELECT * FROM cut WHERE media_id = ? ORDER BY idx", (media_id,)).fetchall()


def span(m, c) -> dict:
    return {} if m["kind"] == "image" else {"t0_ticks": c["start_ticks"], "t1_ticks": c["end_ticks"]}


# ---------------------------------------------------------------------------
# WD tagger
# ---------------------------------------------------------------------------



def stage_tagger(con, media_ids=None):
    pending = todo(con, "tagger", TAGGER_V, media_ids=media_ids)
    if not pending:
        return
    import onnxruntime as ort

    ort.preload_dlls()
    folder = MODELS / "wd-swinv2-tagger-v3"
    sess = ort.InferenceSession(str(folder / "model.onnx"),
                                providers=["CUDAExecutionProvider", "CPUExecutionProvider"])
    print("tagger on", sess.get_providers()[0])
    inp = sess.get_inputs()[0]
    size = inp.shape[1]
    with open(folder / "selected_tags.csv", encoding="utf-8") as f:
        tags = list(csv.DictReader(f))
    names = [t["name"] for t in tags]
    cats = np.array([int(t["category"]) for t in tags])
    lex = db.lexicon_lookup(con, "danbooru")

    def prep(path: Path) -> np.ndarray:
        im = Image.open(path).convert("RGB")
        side = max(im.size)
        canvas = Image.new("RGB", (side, side), (255, 255, 255))
        canvas.paste(im, ((side - im.width) // 2, (side - im.height) // 2))
        arr = np.asarray(canvas.resize((size, size), Image.Resampling.BICUBIC), dtype=np.float32)
        return arr[:, :, ::-1]  # the model was trained on BGR

    for m in pending:
        rows = []
        cuts = cuts_of(con, m["media_id"])
        batch = np.stack([prep(thumb_path(m["sha256"], c["keyframe_ticks"])) for c in cuts])
        probs = np.concatenate([sess.run(None, {inp.name: batch[i:i + 16]})[0] for i in range(0, len(batch), 16)])
        for c, p in zip(cuts, probs):
            sp = span(m, c)
            rating = np.where(cats == 9)[0]
            r = rating[np.argmax(p[rating])]
            rows.append({"kind": "rating", "value": names[r], "num": round(float(p[r]), 3), **sp})
            for i in np.where((cats == 0) & (p >= GENERAL_MIN))[0]:
                rows.append({"kind": "wd_tag", "value": names[i], "num": round(float(p[i]), 3), **sp})
                kind, value = lex.get(names[i], (None, None))
                if kind and value:
                    rows.append({"kind": kind, "value": value, "num": round(float(p[i]), 3),
                                 "basis": f"danbooru {names[i]}", **sp})
            for i in np.where((cats == 4) & (p >= CHARACTER_MIN))[0]:
                eid = catalog.resolve_entity(con, "character", [names[i]])
                rows.append({"kind": "character", "ref_id": eid, "num": round(float(p[i]), 3),
                             "basis": f"wd {names[i]} {p[i]:.2f}", **sp})
        db.put_facts(con, m["media_id"], TAGGER_V, rows)
        db.job_done(con, m["media_id"], "tagger", TAGGER_V)
        con.commit()
        print(f"tagger {m['media_id']:5d} {len(cuts):4d} cuts {len(rows):5d} facts")


# ---------------------------------------------------------------------------
# SigLIP 2 image embeddings
# ---------------------------------------------------------------------------

def stage_embed(con, media_ids=None):
    pending = todo(con, "embed", EMBED_V, media_ids=media_ids)
    if not pending:
        return
    import torch
    from transformers import AutoModel, AutoProcessor

    name = "google/siglip2-so400m-patch14-384"
    model = AutoModel.from_pretrained(name, cache_dir=MODELS, dtype=torch.float16).to("cuda").eval()
    proc = AutoProcessor.from_pretrained(name, cache_dir=MODELS)
    for m in pending:
        cuts = cuts_of(con, m["media_id"])
        for i in range(0, len(cuts), 32):
            part = cuts[i:i + 32]
            ims = [Image.open(thumb_path(m["sha256"], c["keyframe_ticks"])).convert("RGB") for c in part]
            with torch.no_grad():
                x = proc(images=ims, return_tensors="pt").to("cuda")
                f = model.get_image_features(pixel_values=x["pixel_values"].half())
                f = getattr(f, "pooler_output", f)  # transformers 5 returns a model output
                f = torch.nn.functional.normalize(f.float(), dim=-1).cpu().numpy()
            for c, v in zip(part, f):
                db.put_embedding(con, m["media_id"], c["keyframe_ticks"], EMBED_MODEL, v)
        db.job_done(con, m["media_id"], "embed", EMBED_V)
        con.commit()
        print(f"embed  {m['media_id']:5d} {len(cuts):4d} cuts")


# ---------------------------------------------------------------------------
# speech and lyrics
# ---------------------------------------------------------------------------

def decode_audio(path: str) -> np.ndarray | None:
    """16 kHz mono float32 through ffmpeg; None when there is no audio.
    Decoding here keeps faster-whisper off PyAV, whose API keeps moving."""
    proc = subprocess.run(
        [ffmpeg_bin(), "-v", "error", "-nostdin", "-i", path, "-map", "0:a:0",
         "-ac", "1", "-ar", "16000", "-f", "f32le", "-"],
        capture_output=True, timeout=180, **NO_WINDOW,
    )
    if proc.returncode != 0 or not proc.stdout:
        if not any(s.get("codec_type") == "audio" for s in run_ffprobe(path)["streams"]):
            return None
        raise RuntimeError(proc.stderr.decode(errors="replace").strip() or "Audio stream decoded to zero samples")
    return np.frombuffer(proc.stdout, dtype="<f4")


def _cuda12_dlls() -> None:
    """CTranslate2 needs CUDA 12 cuBLAS and cuDNN, which ship as pip wheels
    outside the DLL search path. Run speech in its own process: cuDNN 9 has
    the same file name for CUDA 12 and 13, so it must not share one with torch."""
    import site

    if os.name != "nt":
        return
    for root in site.getsitepackages():
        for d in Path(root).glob("nvidia/*/bin"):
            os.environ["PATH"] = str(d) + os.pathsep + os.environ.get("PATH", "")
            os.add_dll_directory(str(d))


def stage_speech(con, media_ids=None):
    failed, model = False, None
    for m in todo(con, "speech", SPEECH_V, kinds=("video",), media_ids=media_ids):
        path = db.media_path(con, m["media_id"])
        # Old unmounted/moved media used to pass None to subprocess, aborting
        # the whole stage before the recording that triggered it was reached.
        if path is None and media_ids is None:
            continue
        rows = []
        try:
            if path is None:
                raise FileNotFoundError("No online file for this media")
            audio = decode_audio(path)
        except Exception as e:
            failed = True
            db.job_failed(con, m["media_id"], "speech", SPEECH_V, str(e))
            con.commit()
            print(f"speech {m['media_id']:5d} FAILED {e}", flush=True)
            continue
        if audio is not None and model is None:
            _cuda12_dlls()
            from faster_whisper import WhisperModel

            device = os.environ.get("LUMINA_SOURCE_SPEECH_DEVICE", "cuda")
            model = WhisperModel("large-v3", device=device, compute_type="int8" if device == "cpu" else "float16",
                                 download_root=str(MODELS), local_files_only=True)
        try:
            segs, info = model.transcribe(audio, vad_filter=True, beam_size=5) if audio is not None else ((), None)
            for s in segs:
                text = s.text.strip()
                if text and s.no_speech_prob < 0.6:
                    rows.append({
                        "kind": "speech", "value": text,
                        "num": round(float(np.exp(s.avg_logprob)), 3),
                        "t0_ticks": round(Fraction(s.start).limit_denominator(1000) * S),
                        "t1_ticks": round(Fraction(s.end).limit_denominator(1000) * S),
                        "basis": f"lang {info.language} {info.language_probability:.2f}",
                    })
        except Exception as e:
            failed = True
            db.job_failed(con, m["media_id"], "speech", SPEECH_V, str(e))
            con.commit()
            print(f"speech {m['media_id']:5d} FAILED {e}", flush=True)
            continue
        db.put_facts(con, m["media_id"], SPEECH_V, rows)
        db.job_done(con, m["media_id"], "speech", SPEECH_V)
        con.commit()
        print(f"speech {m['media_id']:5d} {len(rows):4d} segments")
    return failed


STAGES = {"tagger": stage_tagger, "embed": stage_embed, "speech": stage_speech}

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("db")
    parser.add_argument("stages", nargs="*")
    parser.add_argument("--media", nargs="+", type=int)
    args = parser.parse_args()
    con = db.connect(args.db)
    try:
        failed = [stage for stage in args.stages or STAGES if STAGES[stage](con, None if args.media is None else set(args.media))]
    finally:
        con.close()
    sys.exit(1 if failed else 0)
