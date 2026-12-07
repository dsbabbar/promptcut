---
name: capcut-voice
description: Make a voiceover from a script with CapCut's text-to-speech voices, or clean up a voice recording by removing background noise, then add the result to a CapCut draft. Use for narration, a voiceover, "read this out", an AI voice, or noisy speech, hum, wind or room noise in a clip.
---

# Voiceovers and voice clean-up

Before the first CapCut account step in this conversation, check the sign-in with `capcut_get_profile` as the `capcut-connect` skill describes.

Both features run on CapCut's servers and return audio as a `vid` that goes straight into a draft. Every call takes `platform: "desktop"` and `OSName` (`windows`, `mac`, `linux` or `unknown`). If CapCut asks for credits or a membership, show its exact quote or link and wait; never estimate a price. If a tool is missing, check the sign-in with `capcut-connect`; if the account is connected, tell the user their CapCut connection doesn't offer it yet.

## Voiceover (text to speech)

1. **Script.** Use the user's script exactly. If they want one written, write it from the agreed story and the footage you've looked at, keep facts, names and numbers as given, and show it before generating. Speech runs at about 2.5 words per second in English; check it fits the picture.
2. **Voice.** Unless the user chose one, search with `search_capcut_material`: `type: "tts_speaker_id"`, `voice_language` (the spoken language, such as `en-US` or `hi-IN`), `prompt` (the delivery, such as "warm female narrator" or "energetic male promo") and `top_n`. A result whose `language` matches is native; one that only lists it in `languages` is multilingual (`language_match` says which). A language code doesn't prove an accent: say so if the user asked for one you can't confirm. There are no audio samples; name the voice you chose and why.
3. **Generate.** Split the script where the picture needs separate timing (by sentence or by shot); keep a sentence together when it should flow. For each part, call `capcut_tts_submit` with `unique_key` (a new unique value per part, reused only to retry that same part), `text`, `language` and `voice_resource_id` (the voice's `resource_id`), plus `speed_ratio` only if the user asked for faster or slower speech. Then poll `capcut_tts_query` with the returned `task_id`, waiting `poll_after_seconds` between queries with a background sleep. Parts can run at the same time.
4. **Result.** When `status` is `succeeded`, the `audio` list has each output's `vid`, `duration_ms` and `utterances` (word timing within that audio). Note `speed_support`: if speed was requested but isn't supported, say so; don't stretch the audio in the draft.
5. **Place it.** Add each part to the draft with `capcut-draft`: `add_audio` with `kind: "voice"`, `source: "vid://<vid>"`, `start_ms` where it belongs and `duration_ms` from the result. For captions of the narration, turn its `utterances` into cues by adding the part's `start_ms`. In a rough cut, pass the parts as `voice` entries in `cut.json` instead (`vid`, `start_ms`, `duration_ms`, and `cues` from the utterances in the audio's own time). Lower music under narration with `duck`, using the narration's ranges.
6. **Changes.** Regenerate only the parts whose words changed, with a new `unique_key`. Moving narration needs no regeneration.

## Voice clean-up (noise removal)

1. The recording must be uploaded (`capcut-upload`); a video's own sound works too, using the video's `vid`.
2. Call `capcut_audio_denoise_submit` with `vid` and `audio_duration_ms` (from `ffprobe` or the upload), then poll `capcut_audio_denoise_query` with the returned `task_id` at `poll_after_seconds`. Never resubmit an uncertain submission; query first.
3. When `status` is `succeeded`, the `audio` list has the separated tracks, each with a `role` (such as `vocal` for the cleaned voice) and a `vid`. Keep the whole result; report a partial success as it is.
4. In the draft: add the `vocal` track with `add_audio` (`kind: "voice"`, `source: "vid://<vid>"`) at the same `start_ms` and length as the clip it came from, set that clip's own `volume` to 0 with `update` so the noisy sound doesn't play underneath, and keep both in step if the clip is later moved or trimmed. Only mute the original when replacing it this way.

## Checking

Claude can't listen to audio. Say so instead of claiming the voice or clean-up sounds good, and ask the user to listen in the editor or the rendered MP4 (`capcut-render`). You can check measurable things: lengths, that narration fits its shots, and that captions match the words.
