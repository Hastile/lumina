"""Read-only audio semantic comparison, isolated from the GUI and ML runtime."""
from __future__ import annotations

import atexit
import json
import subprocess
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field, ValidationError
from .commands.registry import CommandError
from .media.probe import ffmpeg_bin
from .sourcedb.textvec import TextEncoder, ANALYZERS


class Window(BaseModel):
    model_config = ConfigDict(extra='forbid', allow_inf_nan=False)
    path: str | None = Field(default=None, min_length=1, description="Absolute local audio path; a missing path is reported for this window")
    start: float = Field(default=0, ge=0)
    duration: float = Field(default=10, ge=0.1, le=10)


class Compare(BaseModel):
    model_config = ConfigDict(extra='forbid')
    windows: list[Window] = Field(min_length=1, max_length=16)
    descriptions: list[str] = Field(min_length=1, max_length=32)


TOOLS = {
    'audio_semantic_status': ('Check local audio model/runtime availability without loading it. Read-only; no GUI needed.',
        {'type': 'object', 'properties': {}, 'additionalProperties': False}),
    'audio_compare': ('Compare ACTUAL audio windows with English sound descriptions using local CLAP. '
        'For SFX/BGM selection: supply candidate paths and contrasting descriptions (timbre, instruments, mood, vocals). '
        'Each window is at most 10s; invalid windows are reported by index and valid windows still run. '
        'Sample beginning/middle/end for longer music. Scores are cosine similarities, '
        'NOT probabilities or proof of listening. No freeform audio captioning or transcription. '
        'Filenames are not model input. Read-only; does not import or change the timeline.', Compare.model_json_schema()),
}


class AudioWorker(TextEncoder):
    def _start(self):
        self.proc = subprocess.Popen([str(self.python), '-I', str(ANALYZERS / 'audio_semantics.py')],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            text=True, encoding='utf-8', creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        if not self._read(180).get('ready'):
            self.close()
            raise RuntimeError('Audio worker failed to initialize')

    def compare(self, request):
        with self.lock:
            if self.proc is None or self.proc.poll() is not None:
                self._start()
            self.proc.stdin.write(json.dumps(request) + '\n')
            self.proc.stdin.flush()
            result = self._read(240)
            if 'error' in result:
                raise RuntimeError(result['error'])
            return result


worker = AudioWorker()
atexit.register(worker.close)


def call(name, args):
    model = ANALYZERS / 'models' / 'clap'
    if name == 'audio_semantic_status':
        return {'model': 'laion/clap-htsat-unfused', 'runtime_exists': worker.python.is_file(),
            'model_present': (model / 'config.json').is_file() and any(model.glob('*model*.*')),
            'loaded': worker.proc is not None and worker.proc.poll() is None,
            'device': 'cpu', 'local_only': True, 'freeform_captioning': False}
    try:
        raw = args.get("windows")
        if not isinstance(raw, list) or not 1 <= len(raw) <= 16:
            raise ValueError("Supply 1–16 audio windows")
        windows, invalid = [], {}
        for index, params in enumerate(raw):
            try:
                window = Window.model_validate(params)
                if window.path is None:
                    raise ValueError("Audio window is missing path")
                path = Path(window.path)
                if not path.is_absolute() or not path.is_file():
                    raise ValueError("Expected an existing absolute local file")
                windows.append(window)
            except (ValidationError, ValueError, OSError) as exc:
                invalid[index] = {"status": "error", "error": str(exc), "scores": []}
        if not windows:
            raise CommandError("AUDIO_ANALYSIS_FAILED", "No valid audio windows", windows=invalid)
        request = Compare.model_validate({**args, "windows": windows})
        if any(not x.strip() or len(x) > 400 for x in request.descriptions):
            raise ValueError('Descriptions must be nonempty and at most 400 characters')
        result = worker.compare({**request.model_dump(), 'ffmpeg': ffmpeg_bin()})
        if invalid:
            decoded = iter(result["windows"])
            result = {**result, "windows": [invalid[i] if i in invalid else next(decoded) for i in range(len(raw))]}
        rankings = [{ 'description': description, 'matches': sorted([
            {'window_index': i, 'similarity': score['similarity']}
            for i, window in enumerate(result['windows']) for score in window.get('scores', [])
            if score['description'] == description
        ], key=lambda x: x['similarity'], reverse=True)} for description in request.descriptions]
        return {**result, 'rankings': rankings, 'model': 'laion/clap-htsat-unfused', 'evidence': 'decoded_audio',
            'score_kind': 'cosine_similarity_not_probability',
            'limitations': ['Relative description matching, not freeform listening or verification.',
                'Only the listed windows were analyzed; use multiple windows for music.',
                'Use English descriptions; low or close scores require review.']}
    except (ValidationError, ValueError, OSError, RuntimeError) as exc:
        raise CommandError('AUDIO_ANALYSIS_FAILED', str(exc)) from exc
