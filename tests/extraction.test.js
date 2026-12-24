import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extractionPlan, sourceMethod, fixedMethod, trackingFields, validateTiming } from '../src/extraction.js'
import { frameAtTime } from '../src/recordingData.js'

test('auto falls back visibly, while an explicit source request blocks unsupported input', () => {
  const unsupported = { reason: 'Unsupported layout' }
  assert.equal(extractionPlan('auto', null).method, undefined)
  assert.equal(extractionPlan('auto', {}).method, sourceMethod)
  assert.equal(extractionPlan('fixed', {}).method, fixedMethod)
  assert.equal(extractionPlan('source', unsupported).method, undefined)
  assert.equal(extractionPlan('auto', unsupported).method, fixedMethod)
  assert.match(extractionPlan('auto', unsupported).message, /Unsupported layout/)
})

test('explicit fixed timing requires the complete 20 Hz sequence', () => {
  const data = { ...trackingFields({ method: fixedMethod, timing: 'fixed' }),
    startMs: 50, endMs: 150, frames: [{ timestampMs: 50 }, { timestampMs: 100 }] }
  validateTiming(data, true)
  validateTiming(data, false)
  assert.throws(() => validateTiming({ ...data, frames: data.frames.slice(1) }, false))
  assert.throws(() => validateTiming({ ...data, frames: data.frames.slice(0, 1) }, true))
  assert.throws(() => validateTiming({ ...data, extraction: { method: 'unknown' } }, true))
})

test('a source flag alone cannot authorize a frame before Start', () => {
  const data = { ...trackingFields({ method: sourceMethod, timing: 'source', includesPriorFrame: true }),
    startMs: 50, endMs: 150, frames: [{ timestampMs: 30 }] }
  assert.throws(() => validateTiming(data, false), /extraction metadata/)
  assert.equal(data.tracker.settings.sampleRateHz, undefined)
  assert.throws(() => validateTiming(data, true, new ArrayBuffer(0)), /source MP4/)
  assert.throws(() => validateTiming({ ...data, extraction: undefined }, true))
})

test('source playback follows long frames but never skips an empty detection', () => {
  const frames = [{ timestampMs: 0, hands: [{}] }, { timestampMs: 110, hands: [] }]
  assert.equal(frameAtTime(frames, 100), null)
  assert.equal(frameAtTime(frames, 100, true), frames[0])
  assert.equal(frameAtTime(frames, 115, true), frames[1])
})
