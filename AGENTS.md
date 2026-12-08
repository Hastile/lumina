# Lumina

For Caddynote chat replies and narration, follow the Korean style guidance in [01_COMMON.md, section 3](docs/content-project/01_COMMON.md). When the user asks about an edit, name the line and the shot in plain Korean.

Start every Caddynote script task by locating and reading the relevant existing scripts. Follow the source order in [02_SCRIPT.md, section 1](docs/content-project/02_SCRIPT.md) before drafting, revising, or reviewing a script.

Premiere-style video editor (Electron app in `app/`, Python engine in `engine/`). Projects are edited through the Lumina MCP server (`uv run --project engine lumina mcp`).

## Shared Caddynote editing grammar (Codex / Claude)

Before planning or editing Caddynote Shorts or long-form videos, read `docs/editing-grammar/README.md` and the relevant linked grammar/workflow files. Common cut grammar applies to both formats. Learn the purpose of reference edits and improve their clarity; do not reproduce defects or treat clip-duration statistics as hard cut rules. For Hoshino, the reference is `인계 파일/타카나시 호시노.prproj`, sequence `시퀀스 09`.

Before creating, changing, or recreating special/graphic captions in either format, read `docs/editing-grammar/캐디노트_특수자막_지침_v1.0.md`. Center the main emphasis horizontally by default; justify side placement by its role and verify complete text, rendered bounds, and motion in actual frames. OCR boxes and keyframe counts are not visual verification. Codex and Claude share this rule.

Before adding ElevenLabs audio tags to a Caddynote script, read `docs/shorts-editing/elevenlabs-tts.md` and apply its v2.0 narration guide to the approved script.

One-off audits, benchmark extracts and the retired Chat package live in `archive/docs/` (`docs/` stays a lean rule set). Do not treat them as editing rules; open them only to re-check the evidence they hold. `archive/docs/README.md` maps each folder to its old path.

Fold recurring corrections into the existing rule for that topic. State when it applies, what to change and how to check the result. Keep named examples and timestamps in reference material or the individual project.

## Shorts-specific instructions

Before creating, retiming, or revising Caddynote Shorts captions or their effects, read [the Shorts caption workflow](docs/shorts-editing/shorts-caption-effect-grammar.md). Verify the latest script, single-line cue breaks, and effect placement before saving.

Before editing a Short in a Lumina project, read `docs/shorts-editing/CARD.md` (one page: the tool flow and the judgments the tools cannot make). Open `docs/shorts-editing/README.md` and the grammar files only for what the card does not cover or the user newly corrects. The user's requests are terse (a Short's name, a pasted file path, "마무리"); the table at the top of the card says what each one means. Carry out the whole flow without asking for the steps. Edit through the Lumina MCP tools so the user can watch the work in the app; do not change `.lumina` files with side scripts.

## Editing source folders

For new OBS recordings used in Shorts or long-form edits, look in `D:/Dev/lumina/recordings` first. Use a different source when the user provides its path.

When asked to refresh a Caddynote source coverage report, review the matching OBS recordings, move them into the appropriate character or shared video folders, then rebuild the report from the organized project. Before reporting completion, verify that every listed clip resolves to its final path and no identified recording for that project remains in the OBS folder.

For YouTube videos downloaded with Hitomi Downloader, look in `D:/Dev/lumina/downloads/youtube` first. Use the path supplied by the user when given.

## MCP tool profile

For SFX/BGM selection, use `audio_semantic_status` and `audio_compare` to compare actual decoded audio against contrasting English descriptions. Read `docs/audio-semantic-tools.md`. Do not infer sound from filenames/waveforms alone or report CLAP scores as listening verification. The `audio` profile can be combined with `editing` or `shorts`. Claude follows these same instructions.

For small corrections, prefer `get_edit_context` (scoped text/style read) → `edit_batch` (one atomic update with readback) → relevant frame → save. Batch supports shared params over `clip_ids`; do not wrap it in begin/commit or refetch all clips after its readback. Read open reference projects using `project_key` without activating them. See `docs/mcp-fast-editing.md`. `LUMINA_TOOLS=editing` exposes 17 tools; `describe_tools` retrieves hidden schemas on demand.

The Lumina MCP server lists every registered tool unless `LUMINA_TOOLS` narrows it: `editing` (17), `shorts`, `longform`, `core`, `all` (default), or a comma list of profiles, tool names and `prefix*` patterns (e.g. `shorts,clip_slip`). Set it in the MCP server's environment for clients that send every tool schema with each request. A hidden tool still answers if called by name; `describe_tools` retrieves its schema without activating a project.
