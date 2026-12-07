#!/usr/bin/env node
// Turn Claude's rough-cut plan into capcut-draft operations, for the capcut-rough-cut skill.
//
//   node cut.mjs ops --plan cut.json --out ops.json
//
// The plan lists shots taken from uploaded clips, in order, plus optional transcripts, music and narration:
//
//   {
//     "shots": [{ "id": "s1", "vid": "<vid>", "source_start_ms": 1200, "source_end_ms": 4800,
//                 "volume": 1, "transition": { "source": "vimo://...", "duration_ms": 400 } }],
//     "transcripts": { "<vid>": [{ "text": "...", "start_ms": 0, "end_ms": 900, "words": [...] }] },
//     "captions": { "font": "vimo://...", "style": {...}, "position_y": -0.45 },
//     "music": { "source": "sid://...", "volume": 0.5, "fade_out_ms": 1500, "duck": true },
//     "voice": [{ "vid": "<narration vid>", "start_ms": 0, "duration_ms": 3200, "volume": 1 }]
//   }
//
// Shots go on the main track back to back. Each clip's speech moves onto the new timeline with the part of the
// clip it came from: captions for the words that are kept, and the speech ranges the music dips under. Transcript
// times are in the clip's own time (start_ms/end_ms, or start_time/end_time as CapCut's recognition returns them).

import fs from 'node:fs'
import { pathToFileURL } from 'node:url'

const ID = /^[A-Za-z0-9_-]{1,64}$/

function ms(value, label) {
  if (!Number.isInteger(value) || value < 0) throw new Error(`${label} must be a whole number of milliseconds of at least 0`)
  return value
}

function times(item) {
  return [item.start_ms ?? item.start_time, item.end_ms ?? item.end_time]
}

// Moves one clip's utterances onto the timeline for a shot that keeps [from, to) of that clip and starts at `at`.
// An utterance fully inside is kept whole. One that is cut keeps only its words inside the shot when word timings
// exist; without them it's dropped, because its text can't be trimmed to match.
export function mapUtterances(utterances, from, to, at) {
  const cues = []
  for (const u of utterances ?? []) {
    const [start, end] = times(u)
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= from || start >= to) continue
    if (start >= from && end <= to) {
      const cue = { start_ms: at + start - from, end_ms: at + end - from, text: String(u.text ?? '').trim() }
      const words = (u.words ?? []).map(w => ({ w, t: times(w) })).filter(({ t }) => Number.isFinite(t[0]) && Number.isFinite(t[1]))
      if (words.length) cue.words = words.map(({ w, t }) => ({ text: String(w.text).trim(), start_ms: at + Math.max(t[0], start) - from, end_ms: at + Math.min(t[1], end) - from }))
      if (cue.text) cues.push(cue)
      continue
    }
    const kept = (u.words ?? []).filter(w => { const [a, b] = times(w); return a >= from && b <= to && String(w.text ?? '').trim() })
    if (!kept.length) continue
    const words = kept.map(w => { const [a, b] = times(w); return { text: String(w.text).trim(), start_ms: at + a - from, end_ms: at + b - from } })
    cues.push({ start_ms: words[0].start_ms, end_ms: words.at(-1).end_ms, text: words.map(w => w.text).join(' '), words })
  }
  return cues
}

// Speech ranges on the timeline, merged when closer than `gap` ms, for lowering the music.
export function speechRanges(cues, gap = 400) {
  return cues.map(c => [c.start_ms, c.end_ms]).sort((a, b) => a[0] - b[0]).reduce((out, r) => {
    if (out.length && r[0] - out.at(-1)[1] < gap) out.at(-1)[1] = Math.max(out.at(-1)[1], r[1])
    else out.push([...r])
    return out
  }, []).map(([start_ms, end_ms]) => ({ start_ms, end_ms }))
}

export function planToOps(plan) {
  if (!plan || !Array.isArray(plan.shots) || plan.shots.length === 0) throw new Error('plan.shots must list at least one shot')
  const ops = []
  const cues = []
  const ids = new Set()
  let at = 0
  plan.shots.forEach((shot, i) => {
    const label = `shot ${i + 1}`
    if (typeof shot.id !== 'string' || !ID.test(shot.id)) throw new Error(`${label} needs an id of letters, digits, _ or -`)
    if (ids.has(shot.id)) throw new Error(`${label}: id "${shot.id}" is used twice`)
    ids.add(shot.id)
    const vid = String(shot.vid ?? '').replace(/^vid:\/\//, '')
    if (!vid) throw new Error(`${label} (${shot.id}) has no uploaded vid`)
    const from = ms(shot.source_start_ms ?? 0, `${label} source_start_ms`)
    const to = ms(shot.source_end_ms, `${label} source_end_ms`)
    if (to <= from) throw new Error(`${label} (${shot.id}) must end after it starts`)
    const op = { op: 'add_video', id: shot.id, source: `vid://${vid}`, source_start_ms: from, source_end_ms: to }
    if (shot.volume !== undefined) op.volume = shot.volume
    ops.push(op)
    cues.push(...mapUtterances(plan.transcripts?.[vid] ?? plan.transcripts?.[`vid://${vid}`], from, to, at))
    at += to - from
  })
  plan.shots.forEach((shot, i) => {
    if (!shot.transition) return
    if (i === plan.shots.length - 1) throw new Error(`The last shot (${shot.id}) has no next shot to transition into`)
    const t = { op: 'add_transition', id: shot.id, source: shot.transition.source }
    if (shot.transition.duration_ms !== undefined) t.duration_ms = shot.transition.duration_ms
    ops.push(t)
  })
  for (const [i, v] of (plan.voice ?? []).entries()) {
    const vid = String(v.vid ?? '').replace(/^vid:\/\//, '')
    if (!vid) throw new Error(`voice ${i + 1} has no vid`)
    const op = { op: 'add_audio', id: v.id ?? `voice_${i}`, kind: 'voice', source: `vid://${vid}`, start_ms: ms(v.start_ms ?? 0, `voice ${i + 1} start_ms`), duration_ms: ms(v.duration_ms, `voice ${i + 1} duration_ms`) }
    if (v.volume !== undefined) op.volume = v.volume
    ops.push(op)
    for (const c of v.cues ?? []) cues.push({ ...c, start_ms: c.start_ms + op.start_ms, end_ms: c.end_ms + op.start_ms, words: c.words?.map(w => ({ ...w, start_ms: w.start_ms + op.start_ms, end_ms: w.end_ms + op.start_ms })) })
  }
  cues.sort((a, b) => a.start_ms - b.start_ms)
  if (plan.music) {
    const m = { op: 'add_audio', id: 'music', kind: 'music', source: plan.music.source, start_ms: 0, duration_ms: at, volume: plan.music.volume ?? 0.6, loop: true }
    for (const key of ['fade_in_ms', 'fade_out_ms', 'source_start_ms']) if (plan.music[key] !== undefined) m[key] = plan.music[key]
    ops.push(m)
    const ranges = speechRanges(cues)
    if (plan.music.duck !== false && ranges.length) ops.push({ op: 'duck', id: 'music', ranges, to: plan.music.duck_to ?? 0.3 })
  }
  if (plan.captions && cues.length) {
    const c = { op: 'add_captions', cues: cues.map(({ start_ms, end_ms, text, words }) => (words ? { start_ms, end_ms, text, words } : { start_ms, end_ms, text })) }
    for (const key of ['style', 'font', 'font_size', 'position_y']) if (plan.captions[key] !== undefined) c[key] = plan.captions[key]
    ops.push(c, { op: 'reset_caption_layers' })
  }
  return { ops, duration_ms: at, cues: cues.length }
}

function main() {
  const [command, ...rest] = process.argv.slice(2)
  if (command !== 'ops') {
    console.log('Usage:\n  cut.mjs ops --plan cut.json --out ops.json')
    process.exitCode = command ? 1 : 0
    return
  }
  const arg = name => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : undefined }
  const planFile = arg('--plan'), out = arg('--out')
  if (!planFile || !out) throw new Error('ops needs --plan <cut.json> and --out <ops.json>')
  const { ops, duration_ms, cues } = planToOps(JSON.parse(fs.readFileSync(planFile, 'utf8').replace(/^﻿/, '')))
  fs.writeFileSync(out, JSON.stringify(ops, null, 2))
  console.log(JSON.stringify({ success: true, out, operations: ops.length, duration_ms, captions: cues }))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main()
  } catch (error) {
    console.log(JSON.stringify({ success: false, error: error.message }))
    process.exitCode = 1
  }
}
