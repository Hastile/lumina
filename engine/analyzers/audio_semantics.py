"""Local CLAP worker. Only decoded samples, never filenames, enter the model."""
import json
import sys
import subprocess
from pathlib import Path
from functools import lru_cache

import numpy as np
import torch
from transformers import ClapModel, ClapProcessor

torch.set_num_threads(4)
root = Path(__file__).parent / 'models' / 'clap'
processor = ClapProcessor.from_pretrained(root, local_files_only=True)
model = ClapModel.from_pretrained(root, local_files_only=True).eval().to('cpu')


def vector(output):
    # Transformers 4 returns tensors; Transformers 5 returns pooled outputs.
    value = output if isinstance(output, torch.Tensor) else output.pooler_output
    return torch.nn.functional.normalize(value.float(), dim=-1)


@lru_cache(maxsize=128)
def encode(path, mtime, size, start, duration, ffmpeg):
    result = subprocess.run([ffmpeg, '-v', 'error', '-nostdin', '-ss', str(start),
        '-i', path, '-t', str(duration), '-map', '0:a:0', '-ac', '1', '-ar', '48000',
        '-f', 'f32le', 'pipe:1'], capture_output=True, timeout=30,
        creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    if result.returncode:
        raise ValueError(result.stderr.decode('utf-8', errors='replace')[:600])
    pcm = np.frombuffer(result.stdout, dtype='<f4').copy()
    if len(pcm) < 4800 or not np.isfinite(pcm).all():
        raise ValueError('Audio window is empty, invalid, or shorter than 0.1 seconds')
    rms = float(np.sqrt(np.mean(pcm.astype(np.float64) ** 2)))
    if rms < 1e-5:
        return None, len(pcm) / 48000, rms
    with torch.inference_mode():
        embedding = vector(model.get_audio_features(**processor(audio=pcm, sampling_rate=48000, return_tensors='pt')))
    return embedding, len(pcm) / 48000, rms


def analyze(request):
    labels = request['descriptions']
    with torch.inference_mode():
        texts = vector(model.get_text_features(**processor(text=labels, padding=True, return_tensors='pt')))
    results = []
    for item in request['windows']:
        try:
            p = Path(item['path'])
            stat = p.stat()
            embedding, seconds, rms = encode(str(p), stat.st_mtime_ns, stat.st_size,
                item['start'], item['duration'], request['ffmpeg'])
            scores = [] if embedding is None else sorted([
                {'description': label, 'similarity': round(float(score), 5)}
                for label, score in zip(labels, (embedding @ texts.T)[0])
            ], key=lambda x: x['similarity'], reverse=True)
            results.append({**item, 'analyzed_seconds': seconds, 'rms': rms,
                'status': 'near_silence' if embedding is None else 'analyzed', 'scores': scores})
        except Exception as exc:
            results.append({**item, 'status': 'error', 'error': str(exc)[:800]})
    return {'windows': results}


print(json.dumps({'ready': True}), flush=True)
for line in sys.stdin:
    try:
        print(json.dumps(analyze(json.loads(line)), ensure_ascii=True), flush=True)
    except Exception as exc:
        print(json.dumps({'error': str(exc)}), flush=True)
