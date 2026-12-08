"""Read installed Motion Bro pack catalogs; never execute Adobe scripts."""
import json
import os
from pathlib import Path

MEDIA = {'.wav', '.mp3', '.m4a', '.aac', '.flac', '.mp4', '.mov', '.webm', '.png', '.jpg', '.jpeg'}


def catalog(root=None):
    if not root:
        settings = Path(os.environ.get('APPDATA', '')) / 'Adobe/CEP/extensions/Motion Bro/settings.json'
        try:
            root = json.loads(settings.read_text(encoding='utf-8-sig')).get('packsInstallationFolder')
        except (OSError, ValueError):
            pass
    if not root:
        return {'root': '', 'packs': [], 'items': [], 'warnings': ['팩 폴더를 선택하세요']}
    base = Path(root).resolve()
    manifests = [base / 'pack.json'] if (base / 'pack.json').is_file() else sorted(base.glob('*/pack.json'))
    result = {'root': str(base), 'packs': [], 'items': [], 'warnings': []}
    for manifest in manifests[:200]:
        folder = manifest.parent.resolve()
        try:
            if manifest.stat().st_size > 16 * 1024 * 1024:
                raise ValueError('pack.json is too large')
            data = json.loads(manifest.read_text(encoding='utf-8-sig'))
            pack = str(data.get('packName') or folder.name)
            result['packs'].append(pack)

            def local(raw):
                if not isinstance(raw, str) or not raw:
                    return None
                candidate = Path(raw)
                if not candidate.is_absolute():
                    candidate = folder / candidate
                # Relocate a pack copied from another installation folder.
                if not candidate.is_relative_to(folder):
                    parts = raw.replace('\\', '/').split('/')
                    if folder.name not in parts:
                        return None
                    candidate = folder.joinpath(*parts[parts.index(folder.name) + 1:])
                candidate = candidate.resolve()
                return str(candidate) if candidate.is_relative_to(folder) and candidate.is_file() else None

            def visit(nodes, category='', depth=0):
                if depth > 20 or not isinstance(nodes, list):
                    return
                for node in nodes:
                    if not isinstance(node, dict):
                        continue
                    name = str(node.get('name') or '')
                    if node.get('type') == 'category':
                        visit(node.get('children'), ' / '.join(filter(None, [category, name])), depth + 1)
                        continue
                    if len(result['items']) >= 20000:
                        raise ValueError('팩 항목 수 한도 초과')
                    path = local(node.get('path'))
                    suffix = Path(path or str(node.get('path', ''))).suffix.lower()
                    supported = bool(path) and suffix in MEDIA | {'.mogrt', '.aegraphic'}
                    preview = local(node.get('preview'))
                    if preview and Path(preview).suffix.lower() not in MEDIA:
                        preview = None
                    result['items'].append({'id': str(manifest) + ':' + str(len(result['items'])), 'name': name,
                        'pack': pack, 'category': category, 'path': path, 'preview': preview,
                        'kind': 'audio' if suffix in {'.wav','.mp3','.m4a','.aac','.flac'} else 'template' if suffix in {'.mogrt','.aegraphic'} else 'media',
                        'supported': supported, 'reason': '' if supported else '파일 없음' if not path else 'Adobe 전용 · 직접 적용 미지원'})
            visit(data.get('categories', []))
        except (OSError, ValueError, TypeError, RecursionError) as exc:
            result['warnings'].append(f'{folder.name}: {exc}')
    if not manifests:
        result['warnings'].append('pack.json이 있는 팩 폴더 또는 상위 폴더를 선택하세요')
    return result
