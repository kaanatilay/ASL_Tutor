import test from 'node:test'
import assert from 'node:assert/strict'
import { compareSmoothing, replaySmoothing } from '../tools/motionSmoothing.js'
import { track } from './motionTrackFixture.js'

test('threshold accumulates slow movement independently for each landmark', () => {
  const input = track([[0,0],[.01,0],[.02,0]], [0,100])
  const result = replaySmoothing(input, 'threshold')
  assert.deepEqual(result.samples.map(s => s.points[0].x), [0,0,.02])
  assert.deepEqual(result.samples.map(s => s.points[1].x), [0,.02,.04])
})

test('all filters reset on gaps, preserve input and ignore future points', () => {
  const input = track([[0,0],[1,1],null,[4,4],[5,5],[6,6]], [0,250])
  input.samples[4].untilMs -= 1
  const original = structuredClone(input)
  const prefix = track([[0,0],[1,1]], [0,50])
  for (const method of ['raw','threshold','average','adaptive']) {
    const { samples } = replaySmoothing(input, method)
    assert.deepEqual(samples[1].points, replaySmoothing(prefix, method).samples[1].points)
    for (const j of [0,2,3,5]) assert.deepEqual(samples[j], input.samples[j])
  }
  assert.deepEqual(input, original)
  assert.deepEqual(compareSmoothing({ ready: false }, 0), [])
  assert.throws(() => replaySmoothing(input, 'unknown'), RangeError)
})

test('trailing average lags a ramp and adaptive response increases with speed', () => {
  const input = track([[0,0],[.01,0],[.02,0],[.03,0]], [0,150])
  const avg = replaySmoothing(input, 'average')
  assert.equal(avg.samples[3].points[0].x, .02)
  const step = replaySmoothing(input, 'adaptive').samples[1].points
  assert.ok(step[0].x / .01 < step[19].x / .2)
})

test('controlled jitter on a stationary hand decreases for each filter', () => {
  const path = Array.from({ length: 41 }, (_, i) => [i % 2 ? .008 : -.008,0])
  const [raw, threshold, average, adaptive] = compareSmoothing(track(path, [0,2000]), 0)
  assert.equal(threshold.traveledDistance, 0)
  for (const candidate of [threshold, average, adaptive]) {
    assert.ok(candidate.traveledDistance < raw.traveledDistance)
  }
})

test('recovery captures a hook before the endpoint and stays unavailable across gaps', () => {
  const path = [[0,0],[0,1],[1,2],[2,1],[3,1.5]]
  assert.equal(compareSmoothing(track(path, [0,50,200]), 0)[0].recovery, 1)
  path[2] = null
  assert.ok(compareSmoothing(track(path, [0,50,200]), 0).every(t => t.recovery === null))
})
test('a hold can hide a reversal but a gap prevents comparing headings', () => {
  for (const p of [[1,0], null]) {
    const input = track([[0,0],[1,0],p,[1,0],[0,0]], [0,200])
    const [raw] = compareSmoothing(input, 0)
    assert.equal(raw.sharp, 0)
    assert.equal(raw.sharpAfterHolds, p ? 1 : 0)
  }
})
