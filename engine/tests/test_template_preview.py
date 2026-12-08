import io
import json
import zipfile
from PIL import Image
from lumina.io.template_preview import inspect_template


def package(path, entries):
    with zipfile.ZipFile(path, 'w') as z:
        for key, value in entries.items():
            z.writestr(key, value)


def test_thumbnail_and_localized_controls(tmp_path):
    buf = io.BytesIO()
    Image.new('RGB', (1920, 1080), 'red').save(buf, 'PNG')
    p = tmp_path / 'preview.mogrt'
    package(p, {'thumb.png': buf.getvalue(), 'definition.json': json.dumps({
        'capsuleName': '샘플', 'clientControls': [{'type': 6, 'uiName': {'strDB': [{'localeString': 'ko_KR', 'str': '제목'}]}, 'value': {'strDB': [{'str': '안녕'}]}}]})})
    result = inspect_template(str(p))
    assert result['thumbnail'].startswith('data:image/jpeg;base64,')
    assert result['status'] == 'unsupported'
    assert result['controls'][0]['name'] == '제목'
    assert result['controls'][0]['value'] == '안녕'
    assert result['metadata']['capsuleName'] == '샘플'


def test_nested_ae_and_invalidation(tmp_path, monkeypatch):
    from lumina.io import template_preview as module
    monkeypatch.setattr(module, 'read_aep_text_layers', lambda _: {'width': 1080, 'height': 1920, 'layers': [{'name': 'Title', 'text': 'Hello', 'font_family': 'Test'}]})
    inner = io.BytesIO()
    with zipfile.ZipFile(inner, 'w') as z:
        z.writestr('project.aep', b'example')
    p = tmp_path / 'nested.mogrt'
    package(p, {'project.aegraphic': inner.getvalue()})
    r = inspect_template(str(p))
    assert r['status'] == 'editable' and r['fields'][0]['font_family'] == 'Test'
    p.write_bytes(b'bad archive')
    assert inspect_template(str(p))['status'] == 'error'


def test_missing_corrupt_and_oversized(tmp_path, monkeypatch):
    from lumina.io import template_preview as module
    assert inspect_template(str(tmp_path / 'missing'))['status'] == 'missing'
    p = tmp_path / 'big.mogrt'
    package(p, {'project.aep': b'x' * 100})
    monkeypatch.setattr(module, 'MAX_MEMBER', 10)
    assert inspect_template(str(p))['status'] == 'error'
