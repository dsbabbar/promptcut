import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mapUtterances, planToOps, speechRanges } from '../scripts/cut.mjs'
import { applyOperations, newDraft, validate } from '../scripts/stdraft.mjs'

const words = (list) => list.map(([text, start_time, end_time]) => ({ text, start_time, end_time }))

test('utterances move with the part of the clip a shot keeps', () => {
  const utts = [
    { text: 'Hello there', start_time: 1000, end_time: 2000, words: words([['Hello', 1000, 1400], ['there', 1500, 2000]]) },
    { text: 'Cut me off', start_time: 2500, end_time: 3500, words: words([['Cut', 2500, 2800], ['me', 2900, 3100], ['off', 3200, 3500]]) },
    { text: 'No words here', start_time: 3000, end_time: 4500 },
    { text: 'Outside', start_time: 6000, end_time: 7000 },
  ]
  // The shot keeps 800-3150 of the clip and starts at 10000 on the timeline.
  const cues = mapUtterances(utts, 800, 3150, 10000)
  assert.deepEqual(cues[0], { start_ms: 10200, end_ms: 11200, text: 'Hello there', words: [{ text: 'Hello', start_ms: 10200, end_ms: 10600 }, { text: 'there', start_ms: 10700, end_ms: 11200 }] })
  assert.deepEqual(cues[1], { start_ms: 11700, end_ms: 12300, text: 'Cut me', words: [{ text: 'Cut', start_ms: 11700, end_ms: 12000 }, { text: 'me', start_ms: 12100, end_ms: 12300 }] })
  assert.equal(cues.length, 2, 'a cut utterance without word timings is dropped, and one outside the shot too')
})

test('speech ranges merge when close together', () => {
  assert.deepEqual(speechRanges([{ start_ms: 0, end_ms: 1000 }, { start_ms: 1200, end_ms: 2000 }, { start_ms: 3000, end_ms: 3500 }]),
    [{ start_ms: 0, end_ms: 2000 }, { start_ms: 3000, end_ms: 3500 }])
})

test('a cut plan becomes a valid draft: shots, captions on the new timeline, music lowered under speech', () => {
  const plan = {
    shots: [
      { id: 'hook', vid: 'v2', source_start_ms: 4000, source_end_ms: 6000, transition: { source: 'vimo://t', duration_ms: 300 } },
      { id: 'talk', vid: 'v1', source_start_ms: 1000, source_end_ms: 4000 },
    ],
    transcripts: { v1: [{ text: 'Welcome in', start_ms: 1500, end_ms: 2500, words: [{ text: 'Welcome', start_ms: 1500, end_ms: 2000 }, { text: 'in', start_ms: 2000, end_ms: 2500 }] }] },
    captions: { font: 'vimo://1' },
    music: { source: 'sid://m', volume: 0.5, fade_out_ms: 1000 },
  }
  const { ops, duration_ms, cues } = planToOps(plan)
  assert.equal(duration_ms, 5000)
  assert.equal(cues, 1)
  const { draft } = applyOperations(newDraft(1080, 1920), ops)
  assert.deepEqual(validate(draft), [])
  assert.deepEqual(['hook', 'talk'].map(id => draft.segments.find(s => s.id === id).timeline['start.ms']), [0, 2000])
  const caption = draft.segments.find(s => s.type === 'TEXT')
  assert.deepEqual([caption.timeline['start.ms'], caption.timeline['duration.ms'], caption.attributes.content], [2500, 1000, 'Welcome in'])
  const music = draft.segments.filter(s => s.type === 'AUDIO')
  assert.ok(music.length >= 2, 'the music was split to dip under the speech')
  assert.ok(music.some(s => s.attributes.volume < 0.5))
})

test('narration is added as voice, with its captions moved to where it starts', () => {
  const { ops } = planToOps({
    shots: [{ id: 'a', vid: 'v1', source_start_ms: 0, source_end_ms: 5000 }],
    voice: [{ vid: 'tts1', start_ms: 1000, duration_ms: 2000, cues: [{ start_ms: 0, end_ms: 1500, text: 'Hi' }] }],
    captions: {},
  })
  const { draft } = applyOperations(newDraft(1920, 1080), ops)
  const voice = draft.segments.find(s => s.id === 'voice_0')
  assert.deepEqual([voice.attributes.meta_type, voice.attributes.auto_loop, voice.timeline['start.ms']], ['TTS', false, 1000])
  assert.equal(draft.segments.find(s => s.type === 'TEXT').timeline['start.ms'], 1000)
})

test('bad cut plans are refused with the shot named', () => {
  assert.throws(() => planToOps({ shots: [] }), /at least one shot/)
  assert.throws(() => planToOps({ shots: [{ id: 'a', vid: 'v', source_start_ms: 5, source_end_ms: 5 }] }), /end after it starts/)
  assert.throws(() => planToOps({ shots: [{ id: 'a', source_end_ms: 5 }] }), /no uploaded vid/)
  assert.throws(() => planToOps({ shots: [{ id: 'a', vid: 'v', source_end_ms: 5, transition: { source: 'vimo://t' } }] }), /no next shot/)
})
