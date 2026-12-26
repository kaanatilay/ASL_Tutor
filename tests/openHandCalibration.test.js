import test from 'node:test'
import assert from 'node:assert/strict'
import { createOpenHandCalibration, findOpenHandCalibration, palmSize } from '../src/openHandCalibration.js'

const options = { width: 1280, height: 720 }

// Synthetic open palm with straight fingers and a relaxed, unused thumb.
function frame(timestampMs, scale = 1, shift = 0, side = 'Right') {
  const points = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }))
  for (const [j, base] of [5, 9, 13, 17].entries()) {
    for (let k = 0; k < 4; k++) {
      points[base + k] = { x: (j - 1.5) * .02 * (side === 'Right' ? 1 : -1), y: .08 + k * .02, z: 0 }
    }
  }
  const landmarks = points.map(p => ({ x: .5 + shift + scale * p.x, y: .5 + scale * p.y, z: 0 }))
  return { timestampMs, hands: [{ landmarks, worldLandmarks: points, handedness: [{ categoryName: side, score: .95 }] }] }
}

test('recorded and streaming detection agree on the first complete hold before T1', () => {
  const frames = [10, 85, 180, 250, 310, 410].map(t => frame(t))
  const detector = createOpenHandCalibration(options)
  const results = frames.map(f => detector.push(f))
  assert.equal(results.at(-2).heldMs, 300)
  const baseline = results.at(-1)
  assert.equal(baseline.ready, true)
  assert.equal(baseline.startMs, 10)
  assert.equal(baseline.endMs, 410)
  assert.equal(baseline.sampleCount, 6)
  assert.equal(baseline.scale, palmSize(frames[0].hands[0].landmarks, 1280, 720))
  assert.equal(detector.push({ timestampMs: 500, hands: [] }), baseline)
  assert.deepEqual(findOpenHandCalibration(frames, 411, options), baseline)
  assert.equal(findOpenHandCalibration(frames, 410, options).ready, false)
  assert.equal(findOpenHandCalibration(frames, 10, options).reason, 'no-lead-in')
})

test('gaps, lost hands and duplicate times cannot build a false hold', () => {
  const detector = createOpenHandCalibration(options)
  detector.push(frame(0))
  assert.equal(detector.push(frame(101)).reason, 'tracking-gap')
  assert.throws(() => detector.push(frame(101)), /increasing/)
  assert.equal(detector.push({ timestampMs: 150, hands: [] }).reason, 'no-hand')
  assert.equal(detector.push(frame(200)).heldMs, 0)
  assert.throws(() => createOpenHandCalibration({ width: 0, height: 720 }))
  assert.throws(() => findOpenHandCalibration([], null, options))
})

test('rejects invalid poses with a specific reason and accepts a mirrored left palm', () => {
  const reason = edit => {
    const f = frame(0)
    edit(f.hands[0], f.hands)
    return createOpenHandCalibration(options).push(f).reason
  }
  assert.equal(reason((h, hands) => hands.push(h)), 'multiple-hands')
  assert.equal(reason(h => { h.handedness[0].score = .4 }), 'uncertain-handedness')
  assert.equal(reason(h => { h.handedness[0].categoryName = 'Left' }), 'unexpected-hand')
  assert.equal(reason(h => { h.worldLandmarks[8].y = .08 }), 'extend-fingers')
  assert.equal(reason(h => { h.landmarks[0].z = NaN }), 'invalid-palm-size')
  assert.equal(reason(h => { for (const p of h.worldLandmarks) p.x *= -1 }), 'face-camera')
  const left = createOpenHandCalibration({ ...options, side: 'Left' })
  assert.equal(left.push(frame(0, 1, 0, 'Left')).reason, 'hold-open')
})

test('unstable windows slide forward and recover without restarting the attempt', () => {
  for (const [initial, reason] of [[frame(0, 2), 'unstable-size'], [frame(0, 1, .12), 'wrist-moving']]) {
    const detector = createOpenHandCalibration(options)
    detector.push(initial)
    for (const t of [100, 200, 300]) detector.push(frame(t))
    assert.equal(detector.push(frame(400)).reason, reason)
    assert.equal(detector.push(frame(500)).startMs, 100)
  }
})
