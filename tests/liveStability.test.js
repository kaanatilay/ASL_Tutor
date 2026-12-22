import test from 'node:test'
import assert from 'node:assert/strict'
import { Quaternion, Vector3 } from 'three'
import { motionBlend, followRotation } from '../src/liveHandRig.js'
import { createLetterDisplay } from '../src/recognitionDisplay.js'
import { createFreeSession } from '../src/freeRecognition.js'

// Compare the same 0.5 seconds of movement across display refresh rates,
// including frames that cross from fast motion into small corrections.
test('palm, wrist and finger settling depends on elapsed time', () => {
  for (const channel of ['palm', 'wrist', 'joint']) {
    for (const fps of [10, 20, 30, 60, 120]) {
      let distance = 1
      for (let i = 0; i < fps / 2; i++) distance *= 1 - motionBlend(1 / fps, distance, channel)
      assert.ok(Math.abs(distance - (1 - motionBlend(.5, 1, channel))) < 1e-9)
    }
  }
})

// Compare with the former fixed rates at the same elapsed time.
test('live smoothing reduces tiny corrections and follows large moves faster', () => {
  for (const channel of ['palm', 'wrist', 'joint']) {
    const prior = 1 - Math.exp(-(channel === 'joint' ? 14 : 10) / 60)
    assert.ok(motionBlend(1 / 60, .01, channel) < prior)
    assert.ok(motionBlend(1 / 60, 1, channel) > prior)
  }
})

test('live rotation follows the target while demo seeks immediately', () => {
  const target = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 1)
  const current = new Quaternion()
  followRotation(current, target, .05, 'joint')
  assert.ok(current.angleTo(target) > 0 && current.angleTo(target) < .5)
  followRotation(current, target, 0, 'demo')
  assert.ok(current.equals(target))
  assert.equal(motionBlend(0, 1, 'demo'), 1)
})

test('continuous uncertainty expires after 150 ms and cannot confirm a pending sign', () => {
  const show = createLetterDisplay()
  assert.equal(show('pending', 'A', 0).letter, null)
  show('confirmed', 'A', 200)
  assert.equal(show('unsure', null, 300).until, 450)
  assert.deepEqual(show('unsure', null, 449), { letter: 'A', until: 450 })
  assert.equal(show('unsure', null, 450).letter, null)
  assert.equal(show('pending', 'A', 460).letter, null)
})

test('a brief dropout can recover the same letter but loss or a different candidate clears it', () => {
  for (const state of ['missing', 'interrupted', 'collecting', 'unavailable', 'pending']) {
    const show = createLetterDisplay()
    show('confirmed', 'B', 0)
    show('unsure', null, 80)
    assert.deepEqual(show('pending', 'B', 160), { letter: 'B', until: null })
    assert.equal(show(state, state === 'pending' ? 'D' : null, 200).letter, null)
  }
})

// Simulate distinct tracker clocks with a short uncertain reading. The raw
// candidate still needs 200 ms to reconfirm even when the display holds.
test('display recovery leaves raw recognition unchanged at different input rates', () => {
  const points = Array.from({ length: 21 }, (_, i) => ({ x: i * .003, y: i ? .06 + i * .002 : 0, z: i * .001 }))
  for (const fps of [8, 10, 12, 15, 20, 30, 60]) {
    let candidate = 'B'
    const session = createFreeSession(() => ({ candidate }))
    const show = createLetterDisplay()
    for (let i = 0; i <= fps + 1; i++) {
      const now = Math.round(i * 1000 / fps)
      candidate = i === fps ? null : 'B'
      const raw = session({ timestamp: now, handedness: 'Right', score: .99, landmarks: points, worldLandmarks: points }, now)
      const view = show(raw.state, raw.result?.candidate, now)
      if (i >= fps) {
        assert.equal(raw.state, i === fps ? 'unsure' : 'pending')
        assert.equal(view.letter, 'B')
      }
    }
  }
})
