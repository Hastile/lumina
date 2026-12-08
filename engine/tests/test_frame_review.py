import json
import subprocess

import pytest
from PIL import Image

from lumina.frame_review import bounds, inspect
from lumina.commands.registry import CommandError
from lumina.cut_review import scoped_check
from lumina.engine import MediaServices
from lumina.media.probe import ffmpeg_bin
from lumina.adb.quiet_process import NO_WINDOW
from lumina.session import Session


@pytest.fixture
def source(tmp_path):
    # One unwanted blue frame surrounded by red; a keyframe sheet can miss it.
    for n in range(10):
        Image.new('RGB', (64, 36), 'blue' if n == 6 else 'red').save(tmp_path / f'{n:03d}.png')
    path = tmp_path / 'single-frame.mkv'
    subprocess.run([ffmpeg_bin(), '-v', 'error', '-framerate', '30000/1001', '-i',
                    str(tmp_path / '%03d.png'), '-c:v', 'ffv1', str(path)], check=True, **NO_WINDOW)
    return path


def test_consecutive_frame_and_pts_evidence(source):
    result = inspect('inspect_source_frames', {'path': str(source), 'start_frame': 4, 'count': 5}, None)
    meta = json.loads(result.content[-1].text)
    assert result.content[0].type == 'image'
    assert [f['frame'] for f in meta['frames']] == [4, 5, 6, 7, 8]
    assert meta['frames'][2]['mean_rgb_change'] > .5
    assert meta['frames'][3]['mean_rgb_change'] > .5
    assert meta['frames'][1]['mean_rgb_change'] < .01
    assert meta['frames'][2]['pts_seconds'] == pytest.approx(6 * 1001 / 30000, abs=.001)
    assert meta['complete'] and meta['verdict'] == 'not_assessed'


def test_sampling_and_eof_are_not_clean_verdicts(source):
    result = inspect('inspect_source_frames', {'path': str(source), 'start_frame': 7, 'count': 4, 'step': 2}, None)
    meta = json.loads(result.content[-1].text)
    assert [f['frame'] for f in meta['frames']] == [7, 9]
    assert not meta['complete']
    assert meta['coverage'] == 'sampled_not_boundary_proof'
    with pytest.raises(CommandError):
        inspect('inspect_source_frames', {'path': str(source), 'start_frame': 100}, None)


@pytest.mark.parametrize('args', [{'start_frame': -1}, {'start_frame': 0, 'count': 25}, {'start_frame': True}, {'start_frame': 0, 'step': 0}])
def test_invalid_ranges(args):
    with pytest.raises(CommandError):
        bounds(args)


def test_sequence_frames_render_consecutively_from_one_snapshot(source):
    session = Session(services=MediaServices())
    seq = session.execute('sequence.create', {'name': 'Review', 'settings': {
        'width': 64, 'height': 36, 'fps_num': 30000, 'fps_den': 1001}})['result']
    mid = session.execute('media.import', {'paths': [str(source)]})['result']['media_ids'][0]
    session.execute('clip.place', {'media_id': mid, 'at': '0f', 'source_out': '10f',
                    'video_track_id': seq['video_tracks'][0], 'take_audio': False})

    class Engine:
        def dispatch(self, method, args):
            assert method == 'snapshot'
            return session.snapshot()

    result = inspect('inspect_timeline_frames', {'sequence_id': seq['sequence_id'], 'start_frame': 5, 'count': 4}, Engine())
    rows = json.loads(result.content[-1].text)['frames']
    assert [r['frame'] for r in rows] == [5, 6, 7, 8]
    # Matroska timestamps are millisecond-quantized: the next red frame
    # starts at .234 s, just AFTER timeline frame 7 (7 * 1001/30000).
    assert rows[1]['mean_rgb_change'] > .5
    assert rows[2]['mean_rgb_change'] < .01
    assert rows[3]['mean_rgb_change'] > .5


def test_scoped_check_keeps_one_frame_inside_clip_and_reports_decoded_pts(source):
    session = Session(services=MediaServices())
    seq = session.execute('sequence.create', {'name': 'Boundary review', 'settings': {
        'width': 64, 'height': 36, 'fps_num': 30000, 'fps_den': 1001}})['result']
    media = session.execute('media.import', {'paths': [str(source)]})['result']['media_ids'][0]
    clip = session.execute('clip.place', {'media_id': media, 'at': '0f', 'source_out': '10f',
                                          'video_track_id': seq['video_tracks'][0], 'take_audio': False})['result']['video_clip_id']
    second = session.execute('clip.place', {'media_id': media, 'at': '12f', 'source_out': '10f',
                                            'video_track_id': seq['video_tracks'][0], 'take_audio': False})['result']['video_clip_id']

    class Engine:
        def dispatch(self, method, args):
            assert method == 'snapshot'
            return session.snapshot()

    version = session.version
    result = scoped_check(Engine(), {'sequence_id': seq['sequence_id'], 'clip_ids': [clip],
                                    'start': '5f', 'end': '8f', 'use_db': False, 'format': 'json'})
    meta = json.loads(result.content[-1].text)
    assert result.content[0].type == 'image'
    assert meta['version'] == session.version == version
    assert meta['coverage'] == 'consecutive_scope'
    rows = [row for row in meta['frames'] if row['in_scope']]
    assert [row['frame'] for row in rows] == [5, 6, 7]
    assert [row['picture_layers'][0]['clip_id'] for row in rows] == [clip] * 3
    assert rows[1]['picture_layers'][0]['source_pts_seconds'] == pytest.approx(0.2002, abs=0.001)
    assert rows[1]['mean_rgb_change'] > .5 and rows[2]['mean_rgb_change'] > .5

    text_only = scoped_check(Engine(), {'sequence_id': seq['sequence_id'], 'start': '5f', 'end': '8f',
                                       'use_db': False, 'boundaries': False, 'profile': 'shorts'})
    assert 'report' in text_only and 'frames' not in text_only
    assert not text_only['problems']
    selected = scoped_check(Engine(), {'sequence_id': seq['sequence_id'], 'clip_ids': [second],
                                      'use_db': False, 'boundaries': False})
    assert [(p['kind'], p['frame'], p['clip_id']) for p in selected['problems']] == [('reuse', 12, second)]
    with pytest.raises(CommandError, match='include at least one frame'):
        scoped_check(Engine(), {'start': '8f', 'end': '8f'})
