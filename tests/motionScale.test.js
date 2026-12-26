import test from 'node:test'
import assert from 'node:assert/strict'
import { estimateMotionScales, selectMotionScales } from '../src/motionScale.js'
import { palmSize } from '../src/openHandCalibration.js'

const video = { width: 800, height: 450, side: 'Right' }
const baseline = { ...video, ready: true, method: 'open-hand', scale: 72, spread: .03, drift: .08 }

// Scale the image independently of the local pose so each track can have
// a different apparent palm size while keeping reliable hand geometry.
function frame(timestampMs, scale = 1) {
  const worldLandmarks = Array.from({ length: 21 }, () => ({ x: 0, y: .09, z: 0 }))
  worldLandmarks[0].y = 0
  worldLandmarks[5].x = .04
  worldLandmarks[17].x = -.04
  const landmarks = worldLandmarks.map(p => ({ x: p.x * scale, y: p.y * scale, z: 0 }))
  return { timestampMs, hands: [{ landmarks, worldLandmarks, handedness: [{ categoryName: 'Right', score: .99 }] }] }
}
const track = { startMs: 0, endMs: 300, extraction: { timing: 'source' },
  frames: [frame(0, 5), frame(50), frame(100, 2), frame(150, 3), frame(200, 6)] }
const estimate = calibration => estimateMotionScales(track, [60, null, 150], video, calibration)

test('both sides use the same method with individual frozen scales for all four combinations', () => {
  const other = { ...baseline, scale: 94 }
  for (const ref of [baseline, undefined]) {
    for (const learner of [other, undefined]) {
      const a = estimate(ref), b = estimate(learner)
      const pair = selectMotionScales(a, b)
      assert.equal(pair.ready, true)
      const method = ref && learner ? 'open-hand' : 'motion-median'
      assert.equal(pair.method, method)
      assert.equal(pair.reference.method, method)
      assert.equal(pair.attempt.method, method)
      assert.ok(Object.isFrozen(pair) && Object.isFrozen(pair.reference) && Object.isFrozen(pair.attempt))
      if (ref && learner) {
        assert.equal(pair.reference.scale, 72)
        assert.equal(pair.attempt.scale, 94)
        assert.equal(pair.reference.spread, .03)
        assert.equal(pair.fallback, null)
      } else {
        assert.equal(pair.reference, a.median)
        assert.equal(pair.attempt, b.median)
        assert.equal(pair.fallback.reference, ref ? null : 'no-calibration')
        assert.equal(pair.fallback.attempt, learner ? null : 'no-calibration')
      }
      assert.equal(a.openHand?.scale, ref?.scale)
    }
  }
})

test('median includes the frame visible at the first mark and the final mark, excluding context', () => {
  const size = palmSize(track.frames[1].hands[0].landmarks, video.width, video.height)
  const { median } = estimate()
  assert.equal(median.sampleCount, 3)
  assert.equal(median.scale, 2 * size)
  assert.ok(Math.abs(median.spread - .8) < 1e-10)
})

test('missing hands and corrupt depth do not contribute to a fallback', () => {
  const frames = [frame(0), { timestampMs: 45, hands: [] }, frame(90), frame(120, 3)]
  frames[2].hands[0].landmarks[5].z = NaN
  const result = estimateMotionScales({ ...track, frames }, [0, 140], video, { ready: false, reason: 'tracking-gap' })
  assert.equal(result.median.sampleCount, 2)
  assert.equal(result.median.invalidSizes, 1)
  assert.equal(result.median.scale, estimate().median.scale)
  assert.equal(selectMotionScales(estimate(baseline), result).fallback.attempt, 'tracking-gap')
})

test('incompatible and invalid calibrations are rejected before pairing', () => {
  assert.equal(estimate({ ...baseline, width: 400 }).calibrationIssue, 'resolution-changed')
  assert.equal(estimate({ ...baseline, side: 'Left' }).calibrationIssue, 'hand-changed')
  assert.equal(estimate({ ...baseline, scale: Infinity }).calibrationIssue, 'invalid-calibration')
  assert.throws(() => estimateMotionScales(track, [0, 100], { ...video, height: 0 }))
})

test('withholds both scales when a fallback cannot be formed', () => {
  const incomplete = estimateMotionScales(track, [null, 50], video)
  const empty = estimateMotionScales({ ...track, frames: [] }, [10, 100], video, baseline)
  const pair = selectMotionScales(empty, incomplete)
  assert.equal(pair.ready, false)
  assert.equal(pair.reference, null)
  assert.equal(pair.attempt, null)
  assert.deepEqual(pair.unavailable, { reference: 'no-usable-samples', attempt: 'missing-gesture-bounds' })
})
