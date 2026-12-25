"""Atomic, GUI-visible compound edits. No file I/O, jobs or nested transactions."""
from __future__ import annotations

import json
from typing import Any

from pydantic import Field, ValidationError

from .project import seq_of
from .registry import REGISTRY, CommandError, Context, Params, command


# Explicit allowlist: newly registered commands must not silently gain batch access.
SAFE_COMMANDS = frozenset("""
clip.place clip.move clip.trim clip.remove clip.razor clip.set clip.set_speed clip.frame_hold
clip.link clip.unlink clip.roll clip.slip clip.slide clip.rate_stretch clip.paste_attributes
clip.set_property clip.set_keyframe_ease clip.toggle_animation clip.keyframe clip.set_keyframes
clip.reset_motion clip.set_uniform_scale clip.fit_to_frame clip.set_audio_tag
graphic.create_text graphic.set_layer graphic.add_layer graphic.remove_layer graphic.match_style
graphic.replace_text graphic.create_shape graphic.add_shape graphic.set_shape graphic.set_image graphic.move_layer
caption.add caption.set caption.set_style caption.split_text caption.merge_next
effect.add effect.remove effect.set effect.set_param effect.toggle_animation effect.keyframe
effect.set_keyframes effect.set_keyframe_ease transition.add transition.set transition.remove
keyframes.set_interp keyframes.move keyframes.delete keyframes.scale keyframes.paste
marker.add marker.update marker.remove track.set track.remove clip.place_shots
bin.create bin.rename bin.delete bin.move_items sequence.rename
""".split())


class EditOperation(Params):
    command: str = Field(description="registered command (graphic.set_layer or MCP spelling graphic_set_layer); describe_tools gives schemas")
    params: dict[str, Any] = Field(default_factory=dict)
    clip_ids: list[str] | None = Field(default=None, min_length=1, max_length=200,
                                     description="repeat a single-clip command with these IDs and shared params")


class EditBatch(Params):
    sequence_id: str | None = None
    operations: list[EditOperation] = Field(min_length=1, max_length=100)
    expected_clips: dict[str, str] = Field(default_factory=dict,
                                         description="optional clip_id:revision from get_edit_context; rejects changed targets before editing")
    readback: bool = Field(default=True, description="return compact final text/styles of changed clips; no second get_clips needed")


@command("edit.batch", EditBatch)
def edit_batch(ctx: Context, p: EditBatch):
    """Apply local clip/caption/graphic/effect edits in ONE call, ONE GUI update and ONE undo step.
    All-or-nothing on error. Use operation.clip_ids for the same edit on many clips.
    No begin/commit needed. Returns affected IDs and compact final text/styles.
    File imports, rendering, audio analysis and nested batches are deliberately separate."""
    from ..edit_context import EditQuery, clip_revision, edit_context
    from .effects import prune_transitions

    aliases = {name.replace(".", "_"): name for name in SAFE_COMMANDS}
    needs_seq = bool(p.sequence_id or p.expected_clips)
    for op in p.operations:
        name = aliases.get(op.command, op.command)
        if name in SAFE_COMMANDS and "sequence_id" in REGISTRY.get(name).params.model_fields:
            needs_seq = True
            break
    seq = seq_of(ctx.doc, p.sequence_id) if needs_seq else None
    existing = {c["id"]: (t, c) for t in seq["tracks"].values() for c in t["clips"].values()} if seq else {}
    stale = [cid for cid, revision in p.expected_clips.items()
             if cid not in existing or clip_revision(existing[cid][1], existing[cid][0]) != revision]
    if stale:
        raise CommandError("STALE_EDIT", "target clips changed; refresh only these clips", clip_ids=stale)
    prepared = []
    # Validate every schema before applying anything; semantic errors roll back the shared Mutator.
    for index, op in enumerate(p.operations):
        name = aliases.get(op.command, op.command)
        if name not in SAFE_COMMANDS:
            raise CommandError("NOT_BATCHABLE", f"{op.command} is not a local batch edit", operation=index,
                               tool=op.command.replace(".", "_"), batchable=False)
        spec = REGISTRY.get(name)
        args = dict(op.params)
        has_seq_field = "sequence_id" in spec.params.model_fields
        if has_seq_field and seq is not None:
            if args.get("sequence_id") not in (None, seq["id"]):
                raise CommandError("BAD_PARAMS", "all operations must target the batch sequence", operation=index)
            args["sequence_id"] = seq["id"]
        if op.clip_ids and ("clip_id" not in spec.params.model_fields or "clip_id" in args or "clip_ids" in args):
            raise CommandError("BAD_PARAMS", "operation.clip_ids requires a single-clip command and no clip IDs in params", operation=index)
        targets = list(dict.fromkeys(op.clip_ids)) if op.clip_ids else [None]
        for cid in targets:
            try:
                parsed = spec.params.model_validate({**args, **({"clip_id": cid} if cid else {})})
            except ValidationError as exc:
                raise CommandError("BAD_PARAMS", f"invalid params for {name}", operation=index,
                                   errors=json.loads(exc.json())) from None
            if name == "clip.place_shots" and any(not shot.media_id or shot.path or shot.cut_id is not None
                                                  for shot in parsed.shots):
                raise CommandError("NOT_BATCHABLE", "batched shot placement requires already imported media_id values",
                                   operation=index, tool="clip_place_shots")
            prepared.append((index, spec, parsed))
            if len(prepared) > 200:
                raise CommandError("BAD_PARAMS", "at most 200 expanded edits per batch")
    first_patch = len(ctx.m.forward)
    results = []
    for index, spec, parsed in prepared:
        try:
            result = spec.handler(ctx, parsed)
            if seq is not None:
                prune_transitions(ctx)
        except CommandError as exc:
            raise CommandError(exc.code, exc.message, **{**exc.details, "operation": index, "command": spec.name}) from exc
        if result is not None:
            results.append({"operation": index, "result": result})
    affected = set()
    if seq is not None:
        for patch in ctx.m.forward[first_patch:]:
            path = patch["path"]
            if len(path) >= 6 and path[:2] == ["sequences", seq["id"]] and path[2] == "tracks" and path[4] == "clips":
                affected.add(path[5])
            elif len(path) >= 4 and path[:2] == ["sequences", seq["id"]] and path[2] == "tracks":
                affected.update(seq["tracks"].get(path[3], {}).get("clips", {}))
                if len(path) == 4:
                    affected.update(cid for cid, (track, _) in existing.items() if track["id"] == path[3])
    remaining = {c["id"] for t in seq["tracks"].values() for c in t["clips"].values()} if seq else set()
    out = {"operations": len(p.operations), "edits": len(prepared), "affected_clip_ids": sorted(affected),
           "removed_clip_ids": sorted(affected - remaining)}
    if results:
        out["results"] = results
    if p.readback and seq is not None and affected & remaining:
        out["readback_total"] = len(affected & remaining)
        out["readback_truncated"] = len(affected & remaining) > 50
        out["readback"] = edit_context(ctx.doc, EditQuery(sequence_id=seq["id"], clip_ids=sorted(affected & remaining)[:200], limit=50))
    return out
