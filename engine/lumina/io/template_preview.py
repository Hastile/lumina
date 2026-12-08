"""Bounded, read-only inspection of MOGRT packages for the template browser."""
import base64
import io
import json
import struct
from functools import lru_cache
from pathlib import Path
import zipfile

from PIL import Image
from .aep import read_aep_text_layers

MAX_MEMBER = 64 * 1024 * 1024


def inspect_template(path: str) -> dict:
    try:
        p = Path(path)
        stat = p.stat()
        return _inspect(str(p.resolve()), stat.st_mtime_ns, stat.st_size)
    except OSError:
        return {"status": "missing", "fields": [], "warning": "원본 파일을 찾을 수 없습니다"}


@lru_cache(maxsize=64)
def _inspect(path: str, mtime: int, size: int) -> dict:
    result = {"status": "unsupported", "fields": [], "thumbnail": None,
              "warning": "AE 애니메이션·효과는 재현하지 않으며 텍스트와 스타일만 근사 변환합니다"}
    budget = [128 * 1024 * 1024]

    def read(z, info):
        if info.file_size > MAX_MEMBER or info.file_size > budget[0]:
            raise ValueError("템플릿 분석 용량 한도를 초과했습니다")
        budget[0] -= info.file_size
        return z.read(info)

    def localized(value):
        if not isinstance(value, dict) or "strDB" not in value:
            return value
        rows = [r for r in value["strDB"] if isinstance(r, dict)]
        return next((r.get("str", "") for r in rows if r.get("localeString") == "ko_KR"), rows[0].get("str", "") if rows else "")

    def scan(z, depth=0):
        infos = z.infolist()
        if len(infos) > 4096:
            raise ValueError("템플릿에 파일이 너무 많습니다")
        # Explicit preview names take precedence over artwork used inside the composition.
        for entry in sorted(infos, key=lambda x: ("thumbnail" not in x.filename.lower(), "preview" not in x.filename.lower(), x.filename)):
            name = entry.filename.lower()
            if not result["thumbnail"] and ("thumb" in name or "preview" in name) and name.endswith((".png", ".jpg", ".jpeg")):
                try:
                    with Image.open(io.BytesIO(read(z, entry))) as im:
                        if im.width * im.height > 20_000_000:
                            continue
                        im.thumbnail((640, 360))
                        buf = io.BytesIO()
                        im.convert("RGB").save(buf, "JPEG", quality=85)
                        result["thumbnail"] = "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()
                except (OSError, Image.DecompressionBombError):
                    pass
            elif name.endswith("definition.json"):
                try:
                    metadata = json.loads(read(z, entry).decode("utf-8-sig"))
                    if isinstance(metadata, dict):
                        result["metadata"] = {k: metadata[k] for k in ("capsuleName", "authorApp", "description", "apiVersion") if isinstance(metadata.get(k), (str, int, float))}
                        result["controls"] = [{"name": localized(c.get("uiName", "")), "type": c.get("type"),
                            "value": localized(c.get("value")), "options": [localized(v) for v in c.get("menucontent", [])]}
                            for c in metadata.get("clientControls", []) if isinstance(c, dict)]
                except (ValueError, UnicodeError):
                    pass
            elif name.endswith(".aep") and not result["fields"]:
                ae = read_aep_text_layers(read(z, entry))
                result.update(width=ae.get("width"), height=ae.get("height"), fields=[
                    {k: layer.get(k) for k in ("name", "text", "font_family", "font_size", "position", "scale", "rotation", "opacity")}
                    for layer in ae.get("layers", [])])
            elif name.endswith(".aegraphic") and depth < 1:
                with zipfile.ZipFile(io.BytesIO(read(z, entry))) as inner:
                    scan(inner, depth + 1)

    try:
        with zipfile.ZipFile(path) as z:
            scan(z)
        if result["fields"]:
            result["status"] = "editable"
        else:
            result["warning"] = "미리보기만 가능 · 변환 가능한 AE 텍스트 레이어가 없습니다"
    except (OSError, ValueError, zipfile.BadZipFile, RuntimeError, IndexError, struct.error, TypeError, KeyError) as exc:
        result.update(status="error", warning=f"MOGRT 분석 실패: {exc}")
    return result
