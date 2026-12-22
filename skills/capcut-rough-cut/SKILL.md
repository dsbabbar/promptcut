---
name: capcut-rough-cut
description: Cut the user's video clips and photos into a finished edit, such as a highlight reel, a vlog, a short for social media, a tightened talk or interview, or a story restructured from footage. Claude watches the material, proposes a cut, builds it as a CapCut draft, checks it with preview frames and can render the MP4. Also covers CapCut's own AI rough cut (AI Lab) when the user asks for it by name. Use when footage should be cut, assembled or restructured, not for adding captions or music to an unchanged video.
---

# Rough cuts: Claude cuts the footage

Before the first CapCut account step in this conversation, check the sign-in with `capcut_get_profile` as the `capcut-connect` skill describes. Make sure the `capcut-connect` skill's setup check has passed before running scripts or ffmpeg.

Claude makes the editing decisions itself: it looks at the clips, reads what's said, proposes the cut, builds it as a CapCut draft, checks it and fixes it. This is how CapCut's own plugin edits in its working modes too.

**CapCut's AI rough cut (AI Lab)** is the alternative, where CapCut's AI makes the cut on its servers. Use it only when the user asks for CapCut's own AI, or a task was already started that way; then follow [ai-lab.md](ai-lab.md) instead of the steps below. Never switch to it on your own, including when a step below fails.

## 1. Brief

Reuse what the user said. Ask only what blocks a sensible proposal, at most two questions:

- **Goal and length:** "a 30-second reel", "under a minute", "the best 3 moments".
- **Shape:** 9:16 for Reels, TikTok and Shorts; 16:9 for YouTube and presentations; 1:1 for feeds. Default to the shape of most of the clips.
- **Story and tone:** chronological, hook first, best moments, a tutorial in steps, a talk tightened; calm, upbeat, funny.
- **Extras:** captions, music, titles, narration. Captions are worth suggesting whenever people speak.

## 2. Understand the material

Start uploading the clips with `capcut-upload` right away (it takes longer than looking). Meanwhile, for each clip:

1. **Facts:** `ffprobe` for length, size, rotation and whether it has sound.
2. **Pictures:** make one contact sheet per clip and look at it:
   `ffmpeg -v error -i <clip> -vf "fps=1/<step>,scale=320:-1,tile=4x3" -frames:v 1 <tmp>/<clip>-sheet.jpg`
   with `<step>` so the 12 tiles cover the clip (its length in seconds divided by 12, at least 1). For a clip where timing matters, find scene changes: `ffmpeg -i <clip> -vf "select='gt(scene,0.3)',showinfo" -f null - 2>&1 | grep pts_time`. Look closer at a moment with `ffmpeg -ss <seconds> -i <clip> -frames:v 1 <tmp>/frame.jpg`.
3. **Speech:** when people talk, get a transcript with word timings through `capcut-captions` (recognition on the uploaded `vid`). Keep the utterances per `vid`, in the clip's own time. The transcript decides talk edits: keep whole sentences, drop false starts, repeats and long pauses.
4. **Photos:** upload them too; a photo is a shot with a length you choose (`add_image`).

Write down what you actually saw and heard per clip (subject, action, quality, best moments with times). Never describe a moment you haven't looked at.

## 3. Propose the cut

Show one table and wait for an OK (skip the wait only if the user said to go ahead without one):

| # | Shot id | Clip | From | To | Seconds | What's in it | Why here |
| --- | --- | --- | --- | --- | --- | --- | --- |

Then one line each for: total length, shape, captions, music (style, not a specific track yet), titles or narration. Cut on action or at the end of a sentence, keep each shot long enough to read (1.5 seconds or more, longer for speech), put the strongest moment first for social video, and match the requested length within a couple of seconds. After the OK, changes the user asks for later are made directly.

## 4. Build the draft

1. Write `<tmp>/cut.json`:

   ```json
   {
     "shots": [
       { "id": "hook", "vid": "<vid>", "source_start_ms": 4000, "source_end_ms": 6200 },
       { "id": "intro", "vid": "<vid>", "source_start_ms": 1200, "source_end_ms": 5800, "transition": { "source": "vimo://<id>" } }
     ],
     "transcripts": { "<vid>": [ { "text": "...", "start_time": 1500, "end_time": 2600, "words": [ ... ] } ] },
     "captions": { "font": "vimo://<id>" },
     "music": { "source": "sid://<id>", "volume": 0.5, "fade_out_ms": 1500 }
   }
   ```

   Use the transcripts exactly as recognition returned them, per `vid`. `music` from `capcut-materials`; it dips automatically under the kept speech (set `"duck": false` to turn that off). Add `"voice"` entries for narration from the `capcut-voice` skill. Leave out `captions` or `music` if not wanted. Photos and anything else go in afterwards with normal `capcut-draft` operations.
2. `node "${CLAUDE_PLUGIN_ROOT}/scripts/cut.mjs" ops --plan <tmp>/cut.json --out <tmp>/ops.json` writes the operations: shots back to back on the main track with their ids, transitions, narration, music with dips under speech, and captions moved from each clip's time onto the new timeline (only words inside the kept part; a cut sentence without word timings is dropped).
3. Follow the `capcut-draft` skill from "An uploaded video with no draft": `stdraft.mjs new` with the chosen canvas, `apply` with `ops.json`, then any extra operations (titles, filters, background blur behind landscape clips in a vertical video, speed ramps). Check the summary against the plan.

## 5. Check and fix

Before saving or showing the result, check it with the `capcut-render` skill's preview frames: a frame just after each cut, the middle of each title and some captions, and the ending. Look at every frame: the right moment in each shot, captions readable and inside the safe zone, nothing black, the subject not cropped out. Fix everything you find in one round, then check again. Small differences (a few hundred milliseconds) don't need another round.

## 6. Deliver

1. Save the draft through `capcut-draft` and give the web editor link.
2. Offer the finished MP4 through `capcut-render` (render it straight away if the user asked for "the video").
3. Summarise the cut in a few lines: length, shots, what was left out and why, music and captions. Mention anything you couldn't check (for example, you can't listen to the audio, only measure it).

## Follow-up

- Changes ("shorter", "swap the second shot", "less music") are made directly on the draft with `capcut-draft`, then checked again with a few preview frames.
- If a CapCut call fails with a login error (for example `check login error`), stop and follow the `capcut-connect` skill.
