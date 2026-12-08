"""Real stdio MCP -> GuiEngine -> isolated WebSocket engine, never the user's GUI."""
import asyncio
import json
import os
from pathlib import Path
import subprocess
import sys

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


def test_editing_profile_over_real_mcp_and_engine_transports(tmp_path):
    async def run():
        env = {**os.environ, "LUMINA_HOME": str(tmp_path / "home"), "LUMINA_CACHE": str(tmp_path / "cache"),
               "LUMINA_SETTINGS": str(tmp_path / "settings.json"), "LUMINA_WARM_ENCODER": "0",
               "LUMINA_TOOLS": "editing", "LUMINA_TEXT_STYLES": str(tmp_path / "styles.json"),
               "LUMINA_PRESETS": str(tmp_path / "presets.json")}
        env.pop("LUMINA_HEADLESS", None)
        cwd = str(Path(__file__).resolve().parents[1])
        binary = os.environ.get("LUMINA_TEST_ENGINE_EXE")
        launch = [binary] if binary else [sys.executable, "-m", "lumina"]
        proc = subprocess.Popen([*launch, "serve"], cwd=cwd, env=env,
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                                creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
        try:
            ready = json.loads(await asyncio.wait_for(asyncio.to_thread(proc.stdout.readline), timeout=20))
            assert ready["ready"]
            params = StdioServerParameters(command=launch[0], args=[*launch[1:], "mcp"], cwd=cwd, env=env)
            async with stdio_client(params) as (read, write):
                async with ClientSession(read, write) as client:
                    await asyncio.wait_for(client.initialize(), timeout=10)

                    async def call(name, args=None):
                        result = await asyncio.wait_for(client.call_tool(name, args or {}), timeout=10)
                        assert not result.is_error, result.content
                        return json.loads(next(c.text for c in result.content if c.type == "text"))

                    names = {t.name for t in (await asyncio.wait_for(client.list_tools(), timeout=10)).tools}
                    assert "edit_batch" in names and "graphic_create_text" not in names
                    schemas = await call("describe_tools", {"names": ["graphic_create_text", "graphic_set_layer"]})
                    assert all(t["input_schema"] for t in schemas["tools"])
                    await call("ensure_editor")
                    await call("sequence_create", {"name": "isolated integration"})
                    ids = []
                    for i in range(5):
                        made = await call("graphic_create_text", {"text": f"source {i}", "at": f"{i * 2}s",
                                                                  "duration": "2s", "stroke_width": 6})
                        ids.append(made["result"]["clip_id"])
                    before = await call("get_edit_context", {"text_contains": "source"})
                    partial = await call("get_edit_context", {"clip_ids": [ids[0], "gone"], "allow_missing": True})
                    assert [c["id"] for c in partial["clips"]] == [ids[0]]
                    assert partial["missing_clip_ids"] == ["gone"]
                    for expected in (False, True):
                        frames = await client.call_tool("get_frame_strip", {"times": ["0f", "3f"], "height": 160})
                        assert not frames.is_error, frames.content
                        assert frames.meta["lumina"]["cache_hit"] is expected
                        assert frames.meta["lumina"]["elapsed_ms"] >= 0
                    result = await call("edit_batch", {"sequence_id": before["sequence_id"],
                        "expected_clips": {c["id"]: c["revision"] for c in before["clips"]},
                        "operations": [{"command": "graphic_set_layer", "clip_ids": ids,
                                        "params": {"stroke_width": 3}}]})
                    assert result["version"] == before["version"] + 1
                    assert all(c["layers"][0]["style"]["stroke_width"] == 3 for c in result["result"]["readback"]["clips"])
                    await call("undo")
                    restored = await call("get_edit_context", {"clip_ids": ids})
                    assert all(c["layers"][0]["style"]["stroke_width"] == 6 for c in restored["clips"])
                    key = (await call("list_projects"))[0]["key"]
                    activated = await call("activate_project", {"key": key})
                    assert "document" not in activated and activated["sequences"]
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait(timeout=5)
            proc.stdout.close()
            proc.stderr.close()

    asyncio.run(asyncio.wait_for(run(), timeout=60))
