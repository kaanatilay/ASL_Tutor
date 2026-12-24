import test from 'node:test'
import assert from 'node:assert/strict'
import { analyzeMotionQuality } from '../src/motionQuality.js'

// A non-collapsed palm with the wrist at the origin.
function hand(categoryName = 'Right', score = .8) {
  const worldLandmarks = Array.from({ length: 21 }, () => ({ x: 0, y: .1, z: 0 }))
  worldLandmarks[0].y = 0
  worldLandmarks[5].x = .04
  worldLandmarks[17].x = -.04
  return { worldLandmarks, handedness: [{ categoryName, score }] }
}
const frame = (timestampMs, ...hands) => ({ timestampMs, hands })
const source = { startMs: 100, endMs: 300, extraction: { timing: 'source' } }

test('weights irregular samples by visible time, clips prior frame and merges adjacent failures', () => {
  const frames = [frame(80, hand()), frame(210), frame(220, hand('Left')), frame(260, hand())]
  const q = analyzeMotionQuality({ ...source, frames }, [110, 210, null, 220, 260, 270])
  assert.equal(q.interval.coveragePercent, 75)
  assert.equal(q.motion.usableMs, 110)
  assert.equal(q.motion.coveragePercent, 68.75)
  assert.equal(q.motion.longestGapMs, 50)
  assert.equal(q.spans[0].startMs, 100)
  assert.equal(q.sampleCount, 4)
  assert.equal(q.markedCount, 5)
  assert.equal(q.usableTargets, 3)
  assert.deepEqual(q.targets.map(t => t.status), ['usable', 'missing', 'unset', 'uncertain', 'usable', 'usable'])
})

test('explains ambiguous detections and supports a left-hand reference', () => {
  const frames = [frame(100, hand('Right', .79)), frame(120, hand(), hand()), frame(140, {}), frame(160, hand('Left'))]
  const data = { ...source, frames }
  const q = analyzeMotionQuality(data, [100, 120, 140, 300])
  assert.deepEqual(q.targets.map(t => t.reason), ['uncertain-handedness', 'multiple-hands',
    'missing-or-invalid-world-landmarks', 'unexpected-hand'])
  assert.equal(q.motion.longestGapMs, 200)
  assert.equal(analyzeMotionQuality(data, [300], 'Left').usableTargets, 1)
})

test('incomplete marks do not invent motion duration or hide missing samples', () => {
  const q = analyzeMotionQuality({ ...source, frames: [] }, [null, 150, null])
  assert.equal(q.motion, null)
  assert.equal(q.interval.longestGapMs, 200)
  assert.equal(q.targets[1].reason, 'no-sample')
  assert.equal(q.markedCount, 1)
  assert.throws(() => analyzeMotionQuality({ ...source, frames: [] }, [200, null, 150]))
})

test('fixed tracking expires after 75 ms and gaps are clipped at both marks', () => {
  const q = analyzeMotionQuality({ startMs: 0, endMs: 250, frames: [frame(50, hand()), frame(200, hand())] },
    [25, 125, 126, 175])
  assert.equal(q.interval.longestGapMs, 75)
  assert.equal(q.motion.longestGapMs, 50)
  assert.equal(q.motion.usableMs, 75)
  assert.equal(q.targets[1].status, 'usable')
  assert.equal(q.targets[2].reason, 'no-sample')
})
