import test from 'node:test'
import assert from 'node:assert/strict'
import { fingerControls, adjustAnimation, validPrecision } from '../src/demoAdjustments.js'
import { tuckedPose } from '../src/demoGenerator.js'
import { gestures } from '../src/gestureDefinitions.js'

const poses = [gestures.A, gestures.B, gestures.S, tuckedPose(2), tuckedPose(3)]

// Check the entire slider rather than just the endpoints. Preserve legacy
// rows with optional fan angles, especially on tucked and closed gestures.
test('whole finger controls preserve neutral and move smoothly through the starting pose', () => {
  const folded = adjustAnimation(gestures.B, { fingers: Array(4).fill('folded') })
  for (const pose of poses) pose.fingers.forEach((row, index) => {
    const { start, angles } = fingerControls(row, index)
    assert.deepEqual(angles, row)
    for (const side of [-100, 0, 100]) {
      let last
      for (let step = 0; step <= 100; step++) {
        const result = fingerControls(row, index, { curl: step - start, side }).angles
        assert.ok(result.every(Number.isFinite))
        if (last) result.forEach((angle, i) => assert.ok(Math.abs(angle - last[i]) < 2.1))
        if (!step) assert.deepEqual(result.slice(0, 3), [0, 0, 0])
        if (step === 100) assert.deepEqual(result.slice(0, 3), folded.fingers[index].slice(0, 3))
        last = result
      }
    }
  })
})

test('fine controls affect one angle and one finger and survive serialized global edits', () => {
  const pose = { ...gestures.B, yawRad: 0 }
  for (let i = 0; i < 4; i++) {
    for (const [axis, key] of ['base', 'middle', 'tip', 'turn', 'fan'].entries()) {
      const precision = Array(4).fill(null)
      precision[i] = { curl: 41, side: -20, [key]: 4 }
      const edits = { precision, spacing: 12, closure: 30, fingers: Array(4).fill('curved') }
      const expected = adjustAnimation(pose, { ...edits, precision: precision.map(p => p && { curl: 41, side: -20 }) })
      const result = adjustAnimation(pose, JSON.parse(JSON.stringify(edits)))
      expected.fingers[i][axis] += 4
      assert.deepEqual(result, expected)
    }
  }
})

test('manual contact adjustment preserves the thumb and recovers offsets after saturation', () => {
  const pose = { ...gestures.S, yawRad: 0, fingerTiming: { fingerDelays: [0, 0, 0, 0] } }
  const edits = { thumb: { mode: 'contact', contact: 'middle' }, closure: 50 }
  const baseline = adjustAnimation(pose, edits)
  const target = curl => adjustAnimation(pose, { ...edits, precision: [null, { tip: 35, curl }] })
  assert.deepEqual(target(0).thumb, baseline.thumb)
  assert.equal(target(100).fingers[1][2], 90)
  assert.equal(target(0).fingers[1][2], baseline.fingers[1][2] + 35)
  assert.deepEqual(adjustAnimation(pose, { ...edits, precision: [] }), baseline)
})

test('precision input rejects unknown controls and invalid offsets', () => {
  for (const invalid of [null, {}, Array(5).fill(null), [{ side: 101 }], [{ curl: NaN }],
    [{ tip: '2' }], [{ base: 181 }], [{ turn: -51 }], [{ extra: 1 }]]) assert.equal(validPrecision(invalid), false)
})
