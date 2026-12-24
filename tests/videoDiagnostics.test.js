import assert from 'node:assert/strict'
import test from 'node:test'
import { dimensions, imageStats, samplePlan, timingStats } from '../src/videoDiagnostics.js'

test('marked motion uses the tracking grid and skips unset slots', () => {
  const plan = samplePlan(6, 1.641026, 4.462054, [2.535632, null, 3.825402])
  assert.equal(plan.label, 'Marked motion')
  assert.equal(plan.times.length, 27)
  assert.equal(plan.times[0], 2.541026)
  assert.equal(plan.times.at(-1), 3.841026)
  assert.deepEqual(samplePlan(3, 1, 1.1, [1, 1.1]).times, [1, 1.05])
})

test('incomplete marks fall back to the interval or bounded full video', () => {
  assert.equal(samplePlan(6, 1, 3, [2, 1]).label, 'Recording interval')
  assert.equal(samplePlan(6, 1, 3, [null, 2]).times.length, 40)
  const long = samplePlan(300, null, null)
  assert.equal(long.truncated, true)
  assert.equal(long.times.length, 240)
  assert.equal(samplePlan(.01, null, null).times.length, 1)
})

test('timing requires several observed gaps and ignores isolated delays', () => {
  assert.equal(timingStats([35, 80]), null)
  assert.equal(timingStats([...Array(12).fill(33), 160]).varied, false)
  assert.equal(timingStats([33, 64, 64, 33, 64, 64]).varied, true)
  assert.equal(dimensions({ videoWidth: 1280, videoHeight: 720 }), '1280 × 720  (16:9)')
  assert.equal(dimensions({ videoWidth: 0, videoHeight: 0 }), 'Unavailable')
})

test('uniform images have zero contrast and edges, while a bright point raises both', () => {
  const pixels = new Uint8ClampedArray(36).fill(64)
  assert.deepEqual(imageStats(pixels, 3, 3), { brightness: 64, contrast: 0, sharpness: 0 })
  pixels.fill(255, 16, 19)
  const stats = imageStats(pixels, 3, 3)
  assert.ok(stats.brightness > 64 && stats.contrast > 0 && stats.sharpness > 0)
})
