from unittest.mock import patch

import pytest

from lumina.audio_review import call
from lumina.commands.registry import CommandError
from lumina.mcp_server import build_tools, describe_tools


def test_schema_discovery():
    assert {'audio_compare', 'audio_semantic_status'} <= {t.name for t in build_tools('editing,audio')}
    assert len(build_tools('editing')) == 17
    assert describe_tools({'names': ['audio_compare']})['tools'][0]['input_schema']['properties']['windows']['maxItems'] == 16


@pytest.mark.parametrize('window', [
    {'path': 'relative.wav'}, {'path': 'x', 'duration': 11},
    {'path': 'x', 'start': -1}, {'path': 'x', 'start': float('nan')},
])
def test_invalid_window(window):
    with patch('lumina.audio_review.worker.compare') as worker:
        with pytest.raises(CommandError):
            call('audio_compare', {'windows': [window], 'descriptions': ['A sound']})
        worker.assert_not_called()


def test_rankings_exclude_silence_and_errors(tmp_path):
    p = tmp_path / 'audio.wav'
    p.write_bytes(b'test')
    result = {'windows': [
        {'status': 'analyzed', 'scores': [{'description': 'impact', 'similarity': .2}]},
        {'status': 'near_silence', 'scores': []},
        {'status': 'analyzed', 'scores': [{'description': 'impact', 'similarity': .5}]},
        {'status': 'error', 'error': 'decode failure'},
    ]}
    with patch('lumina.audio_review.worker.compare', return_value=result):
        actual = call('audio_compare', {'windows': [{'path': str(p)}], 'descriptions': ['impact']})
    assert [r['window_index'] for r in actual['rankings'][0]['matches']] == [2, 0]
    assert actual['score_kind'] == 'cosine_similarity_not_probability'


def test_missing_candidate_keeps_other_window_indices(tmp_path):
    path = tmp_path / "tone.wav"
    path.touch()
    valid = {"status": "analyzed", "scores": [{"description": "impact", "similarity": .5}]}
    with patch("lumina.audio_review.worker.compare", return_value={"windows": [valid]}) as worker:
        result = call("audio_compare", {"windows": [{"duration": 2}, {"path": str(path)}],
                                         "descriptions": ["impact"]})
    assert len(worker.call_args.args[0]["windows"]) == 1
    assert result["windows"][0]["status"] == "error"
    assert result["rankings"][0]["matches"] == [{"window_index": 1, "similarity": .5}]


def test_real_mcp_audio_without_gui(tmp_path):
    import asyncio
    import json
    import os
    import sys
    import wave
    from pathlib import Path
    from mcp import ClientSession, StdioServerParameters
    from mcp.client.stdio import stdio_client
    from lumina.audio_review import call as audio_call
    status = audio_call('audio_semantic_status', {})
    if not status['runtime_exists'] or not status['model_present']:
        pytest.skip('Local CLAP installation required')
    silent = tmp_path / 'silence.wav'
    with wave.open(str(silent), 'wb') as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(48000)
        f.writeframes(bytes(96000))

    async def run():
        params = StdioServerParameters(command=sys.executable, args=['-m', 'lumina', 'mcp'],
            cwd=str(Path(__file__).resolve().parents[1]), env={**os.environ,
                'LUMINA_HOME': str(tmp_path / 'home'), 'LUMINA_WARM_ENCODER': '0', 'LUMINA_TOOLS': 'audio'})
        async with stdio_client(params) as (read, write):
            async with ClientSession(read, write) as client:
                await client.initialize()
                assert 'audio_compare' in {t.name for t in (await client.list_tools()).tools}
                result = await client.call_tool('audio_compare', {'windows': [{'path': str(silent)}],
                    'descriptions': ['A dog barking', 'Soft piano music']})
                assert not result.is_error
                body = json.loads(result.content[0].text)
                assert body['windows'][0]['status'] == 'near_silence'
                assert not body['rankings'][0]['matches']
    asyncio.run(asyncio.wait_for(run(), 60))
