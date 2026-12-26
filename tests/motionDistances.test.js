import test from 'node:test'
import assert from 'node:assert/strict'
import { measureMotionDistances } from '../src/motionDistances.js'

import { track } from './motionTrackFixture.js'

test('signed displacement and traveled distance differ on turns for all 21 landmarks', () => {
  const input = track([[1, 1], [4, 1], [4, 5], [1, 1]], [0, 50, 150])
  const original = structuredClone(input)
  const { gesture, runs, intervals } = measureMotionDistances(input)
  assert.deepEqual(input, original)
  assert.equal(gesture.stepCount, 3)
  assert.deepEqual(gesture.landmarks, runs[0].landmarks)
  for (let i = 0; i < 21; i++) {
    const k = i + 1
    assert.equal(gesture.landmarks[i].displacement, 0)
    assert.equal(gesture.landmarks[i].traveledDistance, 12 * k)
    assert.equal(intervals[0].landmarks[i].traveledDistance, 3 * k)
    assert.deepEqual(intervals[1].landmarks[i], {
      dx: -3 * k, dy: 0, displacement: 3 * k, observedDistance: 9 * k, traveledDistance: 9 * k,
    })
  }
})

test('interrupted intervals retain displacement and only sum observed steps', () => {
  const input = track([[0, 0], [3, 4], null, [99, 0], [100, 0]], [0, 200])
  const { gesture, intervals, runs } = measureMotionDistances(input)
  assert.equal(gesture.status, 'interrupted')
  assert.deepEqual(runs.map(r => r.landmarks[0].traveledDistance), [5, 1])
  assert.deepEqual(gesture.landmarks[0], {
    dx: 100, dy: 0, displacement: 100, observedDistance: 6, traveledDistance: null,
  })
  assert.deepEqual(intervals[0], gesture)
})

test('missing endpoint and isolated observations are distinct from a stationary step', () => {
  const input = track([[1, 1], null, [2, 2], [2, 2], null], [0, 100, 150, 200])
  const { gesture, intervals, runs } = measureMotionDistances(input)
  assert.equal(gesture.status, 'missing-endpoint')
  assert.equal(gesture.landmarks[0].observedDistance, 0)
  assert.equal(gesture.landmarks[0].displacement, null)
  assert.equal(gesture.landmarks[0].traveledDistance, null)
  assert.equal(runs[0].landmarks[0].observedDistance, null)
  assert.equal(intervals[0].landmarks[0].observedDistance, null)
  assert.equal(intervals[1].landmarks[0].traveledDistance, 0)
  assert.equal(intervals[2].landmarks[0].displacement, null)
})

test('shared frames and unset marks leave the continuous gesture intact', () => {
  const input = track([[0, 0], [1, 0], [2, 0], [3, 0]], [0, 25, null, 125, 150])
  const { gesture, intervals } = measureMotionDistances(input)
  assert.deepEqual(intervals.map(r => r.status), ['insufficient-samples', 'unset', 'unset', 'complete'])
  assert.deepEqual(intervals.map(r => r.landmarks[0].traveledDistance), [null, null, null, 1])
  assert.equal(gesture.landmarks[0].traveledDistance, 3)
})

test('normalization failures never produce distance measurements', () => {
  const failed = measureMotionDistances({ ready: false, reason: 'missing-origin' })
  assert.equal(failed.reason, 'missing-origin')
  assert.equal(failed.gesture, null)
  assert.deepEqual(failed.runs, [])
  assert.deepEqual(failed.intervals, [])
})
