---
name: capcut-render
description: Render a CapCut draft to a finished MP4 on CapCut's servers, or render still preview frames to check how an edit looks. Use when the user wants the final video file, an export, a download, "render it", or when Claude should check its own edit (captions fitting, text placement, effects showing) before handing it over.
---

# Render CapCut drafts in the cloud

Before the first CapCut account step in this conversation, check the sign-in with `capcut_get_profile` as the `capcut-connect` skill describes. Make sure the `capcut-connect` skill's setup check has passed before running scripts.

CapCut can render a draft document itself, on its servers, without the user opening the editor:

- **Preview frames:** still images of the edit at chosen moments, for Claude to look at. Use them to check an edit before saving or delivering it.
- **Full render:** the finished MP4. The user gets the video file; the draft stays editable in CapCut as well.

The renderer works from the draft document, so it shows things that cloud drafts drop when saved, such as animation. CapCut decides any charge for rendering: submit directly, and if CapCut asks for confirmation or a purchase, show its exact quote or link and wait for the user. Never estimate a price yourself. Report charges only from what CapCut returns.

## Tools and arguments

Every call takes `platform: "desktop"` (promptcut runs in Claude Code on the user's computer) and `OSName`: `windows`, `mac` or `linux` for the computer Claude Code runs on, or `unknown`.

| Tool | Arguments | Returns |
| --- | --- | --- |
| `codeact_preview_frames_submit` | `stdraft_json` (the prepared draft as a string), `times_ms` (list of moments, in project milliseconds) | a `task_id` |
| `codeact_preview_frames_query` | `task_id` | when `status` is `success`: `image_urls`, one per requested time, in order |
| `codeact_render_submit` | `stdraft_json`, optional `fps` (only if the user asked for a frame rate) | a `task_id` |
| `codeact_render_query` | `task_id` | when `status` is `success`: `vid` and `download_url` |

If a tool is missing, follow the `capcut-connect` skill to check the sign-in, and if the account is connected, tell the user their CapCut connection doesn't offer cloud rendering yet. Read argument names from the tool's schema if they differ from this table.

## 1. Prepare the draft

Start from the latest draft document (the one you saved, or `get_stdraft_snapshot`). Then:

`node "${CLAUDE_PLUGIN_ROOT}/scripts/stdraft.mjs" render-ready --in <tmp>/draft.json --out <tmp>/render.json`

It validates the draft and checks every media and material is something CapCut's renderer can read (uploads, library resources), and lists `problems` to fix first, such as a local file or font. It also moves any audio track that shares a layer number with a picture playing at the same time, which the renderer can't handle, and lists that in `changes`. It prints the video's `duration_ms` and `suggested_preview_times_ms`.

Pass the contents of `render.json` as `stdraft_json`. Use the same prepared file for frames and the full render of one version.

## 2. Check with preview frames

1. Choose times: start from `suggested_preview_times_ms`, and add moments you want to see (a title fully on screen, a transition, the end). Keep to about 12 frames, each inside the video.
2. Call `codeact_preview_frames_submit`, then `codeact_preview_frames_query` with its `task_id`. Wait the returned `poll_after_seconds` (or 5 seconds) between queries by running a short sleep in the background; never call it again and again without waiting.
3. On `success`, save the images: write `[{"url": ..., "name": "frame-<ms>"}]` for each `image_urls` entry to a JSON file and run `node "${CLAUDE_PLUGIN_ROOT}/scripts/download-media.mjs" --out <tmp>/frames --in <items.json>`. Open each saved image and look at it.
4. Check: captions and titles are readable, fit inside the frame and the platform's safe zone, and don't cover faces or key subjects; overlays sit where intended; effects, filters and transitions show; nothing is black or missing. Say only what you actually saw.
5. Fix problems in the draft with `capcut-draft`, then prepare and check again. Combine all fixes in one round before re-rendering.

## 3. Render the video

1. Call `codeact_render_submit`, keep its `task_id`, and tell the user it's rendering (longer videos take minutes). Query `codeact_render_query` with the same `task_id` at the returned interval (or every 10 seconds), waiting with a background sleep between queries.
2. Status handling:
   - `query_failed` with `retryable: true`: query the same task again later. Never submit a second render for the same version.
   - `failed` or `timeout`: report CapCut's message and keep the draft. Ask before submitting again.
   - A paywall or confirmation: show CapCut's quote or link, wait for the user, then continue the same task as CapCut's response says.
3. On `success`, save the MP4 with `download-media.mjs` (`--out ./capcut-output`, or a folder the user names, with a short descriptive name). Check it with `ffprobe` if available (length and size as expected), and give the user the saved path. The download link expires; if it does, query the same `task_id` again for a fresh one.
4. Keep the returned `vid`: it's the rendered video in CapCut, usable for captions (`capcut-captions`) or as a clip in another draft, without uploading it again.

The draft remains the editable version. Save it through `capcut-draft` as usual if it changed, and give the user both the MP4 path and the web editor link.

## Rules

- Never render, mix or export the edit locally with ffmpeg in place of CapCut's renderer, unless the user asks for that. ffmpeg is for checking files only.
- Never resubmit a render or preview that already has a `task_id`; continue it. If unsure whether a submission went through, query first.
- Re-render only when the draft changed. Small differences (a few hundred milliseconds, a caption boundary) don't need another render.
- If a tool returns a login error, stop and follow `capcut-connect`.
