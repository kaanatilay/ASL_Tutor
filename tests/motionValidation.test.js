import test from 'node:test'
import assert from 'node:assert/strict'
import { trajectoryVariants } from '../tools/motionValidation.js'
import { compareSmoothing, replaySmoothing } from '../tools/motionSmoothing.js'
import { measureMotionDirections } from '../src/motionDirections.js'
import { track } from './motionTrackFixture.js'

// Uneven targets exercise remapping when alternate frames are dropped.
function example() {
  return track([[0,0],[2,0],[1,1],[0,2],[1,3],[2,2],[3,1],[4,2]], [0,50,150,350])
}

test('controlled stroke changes preserve the raw reference and isolate the intended movement', () => {
  const input = example()
  const original = structuredClone(input)
  const [base] = compareSmoothing(input, 0)
  const [z] = compareSmoothing(trajectoryVariants(input, 'Z').altered, 0)
  const [j] = compareSmoothing(trajectoryVariants(input, 'J').altered, 0)
  assert.equal(j.recovery, base.recovery / 2)
  z.shares.forEach((share, k) => {
    const expected = base.shares[k] * base.traveledDistance * (k === 1 ? .7 : 1)
    assert.ok(Math.abs(share * z.traveledDistance - expected) < 1e-10)
  })
  assert.deepEqual(input, original)
})

test('sparse replay keeps target links and never bridges a genuine gap', () => {
  const { sparse, gap } = trajectoryVariants(example(), 'Z')
  assert.ok(sparse.samples.length < example().samples.length)
  for (const t of sparse.targets) assert.equal(sparse.samples[t.sampleIndex].sampleMs, t.timeMs)
  assert.equal(measureMotionDirections(sparse).runs.length, 1)
  assert.throws(() => trajectoryVariants(gap, 'Z'), RangeError)
  for (const t of compareSmoothing(gap, 0)) {
    assert.equal(t.traveledDistance, null)
    assert.deepEqual(t.shares, [null,null,null])
  }
})

test('time change keeps raw geometry, reversal flips heading, jitter moves interior points', () => {
  const { original, slower, reversed, jitter } = trajectoryVariants(example(), 'J')
  const heading = t => measureMotionDirections(t).gesture.landmarks[0].degrees
  assert.equal(Math.abs(heading(original) - heading(reversed)), 180)
  assert.equal(slower.targets.at(-1).timeMs, 525)
  assert.deepEqual(compareSmoothing(original, 0)[0], compareSmoothing(slower, 0)[0])
  assert.notDeepEqual(jitter.samples[2].points, original.samples[2].points)
  const adaptive = t => replaySmoothing(t, 'adaptive').samples[1].points
  assert.notDeepEqual(adaptive(original), adaptive(slower))
})
