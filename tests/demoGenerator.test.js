import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { demoVersion } from '../src/demoFeatures.js'
import { generateDemo } from '../src/demoGenerator.js'
import { adjustAnimation } from '../src/demoAdjustments.js'
import { createGesturePlayer, duration, targetTime } from '../src/gestureAnimation.js'

// Synthetic measurements allow clean checkouts to run without private clips.
// The label stays constant while the hand evidence changes.
function fixture(states = 'ffff', nearest = 1) {
  const names = ['index', 'middle', 'ring', 'pinky']
  const fingers = names.map((name, i) => ({
    name, state: { f: 'folded', e: 'extended', c: 'curved' }[states[i]], fanDeg: i,
    bendDeg: { f: [70, 90, 55], e: [5, 10, 8], c: [35, 40, 20] }[states[i]],
  }))
  const hand = { side: 'Right', normalizedJoints: Array(63).fill(0), fingers,
    palm: { yawRad: .8 }, approach: { halfwayMs: [-900, -800, -750, -800, -900] },
    thumb: { gaps: names.map((_, i) => i === nearest ? .2 : 1.5),
      nearestVotes: 6, directions: [[.2, .8, .4], [-.5, .8, .2], [-.8, .6, .1]] } }
  return { schemaVersion: 1, version: demoVersion, letter: 'X', recordingId: 'rec-00001',
    sourceRevision: 'test', keyPoses: [{ timestampMs: 1200, sampleCount: 6, hands: [hand] }] }
}

test('pose selection uses measured relationships, preserves the input and rejects incompatible targets', () => {
  const data = fixture()
  const original = structuredClone(data)
  const draft = generateDemo(data)
  assert.deepEqual(data, original)
  assert.deepEqual(draft.animation, generateDemo({ ...data, letter: 'Y' }).animation)
  assert.equal(draft.relationships.covering, 2)
  assert.equal(generateDemo(fixture('ffff', 2)).relationships.covering, 3)
  for (const invalid of [null, { ...data, version: 'obsolete' }, { ...data, keyPoses: [] },
    { ...data, keyPoses: [...data.keyPoses, ...data.keyPoses] }]) {
    assert.throws(() => generateDemo(invalid), /static demo target/)
  }
  const hand = data.keyPoses[0].hands[0]
  hand.fingers[2].bendDeg[0] = NaN
  assert.throws(() => generateDemo(data), /static demo target/)
})

test('thumb targets replace competing paths without carrying overrides across resets', () => {
  const { animation } = generateDemo(fixture())
  const initial = structuredClone(animation)
  const outside = adjustAnimation(animation, { thumb: { mode: 'outside' } })
  assert.ok(outside.clearance && outside.lift)
  assert.equal(outside.exit, undefined)
  for (const mode of ['alongside', 'diagonal', 'spread', 'openCurve']) {
    const result = adjustAnimation(outside, { thumb: { mode } })
    assert.equal(result.clearance, undefined)
    assert.equal(result.lift, undefined)
    assert.equal(!!result.sweep, mode === 'diagonal')
    assert.deepEqual(result.fingers, outside.fingers)
  }
  for (const [index, contact] of ['index', 'middle', 'ring', 'pinky'].entries()) {
    const thumb = { mode: 'contact', contact }
    const target = adjustAnimation(animation, { thumb })
    assert.equal(target.exit, undefined)
    assert.notDeepEqual(target.thumb, animation.thumb)
    target.fingers.forEach((row, i) => {
      if (i === index) assert.notDeepEqual(row, animation.fingers[i])
      else assert.deepEqual(row, animation.fingers[i])
    })
    const fingers = []
    fingers[index] = 'extended'
    const edited = adjustAnimation(animation, { thumb, fingers, yawDeg: 90 })
    assert.equal(edited.fingers[index][0], 1)
    assert.equal(edited.yawRad, Math.PI / 2)
    assert.deepEqual(edited.thumb, target.thumb)
  }
  assert.deepEqual(animation, initial)
  assert.equal(adjustAnimation(animation, {}), animation)
})

test('all exit gaps coordinate their fingers and support zero through full exposure', () => {
  const { animation } = generateDemo(fixture())
  for (const covering of [1, 2, 3]) {
    const thumb = { mode: 'under', covering }
    const target = adjustAnimation(animation, { thumb })
    assert.equal(target.fingers.filter(row => row[0] < 90).length, covering)
    assert.equal(target.exit.amount, covering === 3 ? .76 : .8)
    for (const exposure of [0, .5, 1]) {
      const result = adjustAnimation(animation, { thumb: { ...thumb, exposure } })
      assert.equal(result.exit.amount, exposure)
      assert.deepEqual(result.fingers, target.fingers)
    }
  }
  const reduced = adjustAnimation(animation, { thumb: { exposure: 0 } })
  assert.deepEqual(reduced, { ...animation, exit: { ...animation.exit, amount: 0 } })
  for (const thumb of [{ mode: 'under', covering: 4 }, { mode: 'contact', contact: 'wrist' },
    { mode: 'outside', exposure: .5 }, { exposure: 2 }, { mode: 'unknown' }]) {
    assert.throws(() => adjustAnimation(animation, { thumb }))
  }
})

test('group controls preserve neutral settings, straight fingers and contact anchors', () => {
  const { animation, relationships } = generateDemo(fixture('eccc'))
  const original = structuredClone(animation)
  const change = edits => adjustAnimation(animation, edits, relationships)
  assert.equal(change({ spacing: 0, closure: 0 }), animation)
  const tight = change({ closure: 100 })
  const relaxed = change({ closure: -100 })
  assert.deepEqual(tight.fingers[0], animation.fingers[0])
  assert.ok(tight.fingers[2][1] > relaxed.fingers[2][1])
  const spread = change({ spacing: 100, closure: 60 })
  assert.deepEqual(spread.fingers[1], animation.fingers[1])
  assert.ok(spread.fingers[0][4] < animation.fingers[0][4])
  assert.deepEqual(spread.thumb, animation.thumb)
  const contact = { mode: 'contact', contact: 'ring' }
  const mixed = change({ thumb: contact, spacing: 80, closure: -50, yawDeg: 30 })
  assert.deepEqual(mixed.fingers[2], change({ thumb: contact }).fingers[2])
  assert.notDeepEqual(mixed.fingers[1], animation.fingers[1])
  assert.equal(mixed.yawRad, Math.PI / 6)
  assert.deepEqual(animation, original)
  for (const bad of [{ spacing: -101 }, { closure: 101 }, { spacing: NaN }]) {
    assert.throws(() => change(bad), /Finger adjustments/)
  }
})

test('tucked fingers retain the exit and an outside thumb clears a relaxing fist', () => {
  const { animation } = generateDemo(fixture())
  const tucked = adjustAnimation(animation, { closure: -100, spacing: 90 })
  assert.deepEqual(tucked.exit, animation.exit)
  assert.deepEqual(tucked.thumb, animation.thumb)
  assert.ok(tucked.fingers[0][2] < animation.fingers[0][2])
  const thumb = { mode: 'outside' }
  const outside = adjustAnimation(animation, { thumb })
  const loose = adjustAnimation(animation, { thumb, closure: -100, spacing: 100 })
  assert.ok(loose.offset[2] > outside.offset[2])
  assert.ok(loose.clearance.radians > outside.clearance.radians)
  assert.deepEqual(loose.fingerTiming, outside.fingerTiming)
})

test('uncertain poses preserve individual measurements and missing timing stays neutral', () => {
  for (const states of ['fffe', 'eecc', 'cccc', 'ecff']) {
    const data = fixture(states)
    const hand = data.keyPoses[0].hands[0]
    hand.approach.halfwayMs.fill(null)
    if (states === 'ecff') hand.thumb.gaps.fill(.9)
    const draft = generateDemo(data)
    assert.equal(draft.relationships.mode, 'measured')
    assert.deepEqual(draft.animation.fingers, hand.fingers.map(f => [...f.bendDeg, 0, f.fanDeg]))
    assert.deepEqual(draft.animation.fingerTiming.fingerDelays, [0, 0, 0, 0])
    assert.ok(draft.review.length)
  }
})

test('preview overrides change only the selected targets and preserve exact automatic values', () => {
  const { animation } = generateDemo(fixture())
  const original = structuredClone(animation)
  const changes = { fingers: ['extended', null, 'curved', 'folded'], yawDeg: 0 }
  const edited = adjustAnimation(animation, changes)
  assert.equal(edited.yawRad, 0)
  assert.deepEqual(edited.fingers.map(row => row[0]), [1, original.fingers[1][0], 52, 89])
  assert.deepEqual(edited.thumb, original.thumb)
  assert.deepEqual(edited.exit, original.exit)
  assert.deepEqual(edited.fingerTiming, original.fingerTiming)
  const palmOnly = adjustAnimation(animation, { yawDeg: -90 })
  assert.equal(palmOnly.yawRad, -Math.PI / 2)
  assert.deepEqual(palmOnly.fingers, original.fingers)
  const oneReset = adjustAnimation(animation, { fingers: [null, null, 'curved', 'folded'] })
  assert.equal(oneReset.yawRad, original.yawRad)
  assert.deepEqual(oneReset.fingers[0], original.fingers[0])
  assert.deepEqual(oneReset.fingers.slice(2), edited.fingers.slice(2))
  assert.equal(adjustAnimation(animation, { fingers: [null], yawDeg: null }), animation)
  assert.deepEqual(animation, original)
  assert.throws(() => adjustAnimation(animation, { yawDeg: 181 }), /rotation/)
  assert.throws(() => adjustAnimation(animation, { fingers: ['unknown'] }), /finger/)
})

// Run all supported motion families against the real V2 bind rotations.
// Check that the hold, reverse path and seek do not depend on prior frames.
test('generated instructions survive serialization and replay on the shipped hand', async () => {
  const bytes = readFileSync(new URL('../public/models/asl_hand_v2.glb', import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
  const entries = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'].map(name => [name, [1, 2, 3].map(i => {
    const bone = scene.getObjectByName(name + '_' + i)
    return { bone, rest: bone.quaternion.clone() }
  })])
  const joints = Object.fromEntries(entries)
  const origin = joints.Thumb[0].bone.position.clone()
  const all = Object.values(joints).flat()
  for (const [states, mode, nearest] of [
    ['ffff', 'alongside'], ['eeee', 'diagonal'], ['ffff', 'outside'], ['cccc', 'openCurve'],
    ['eccc', 'contact'], ['efff', 'spread'], ['ffff', 'under', 1], ['ffff', 'under', 2],
  ]) {
    const data = fixture(states, nearest)
    const hand = data.keyPoses[0].hands[0]
    if (mode === 'alongside') hand.normalizedJoints[12] = -1
    if (mode === 'outside') {
      hand.normalizedJoints[12] = -.1
      hand.fingers.forEach(f => { f.bendDeg[2] = 75 })
    }
    if (['openCurve', 'spread'].includes(mode)) {
      hand.thumb.directions[2][0] = .8
      hand.thumb.gaps.fill(1.5)
    }
    const draft = JSON.parse(JSON.stringify(generateDemo(data)))
    assert.equal(draft.relationships.mode, mode)
    const player = createGesturePlayer(draft.animation, joints, joints.Thumb, origin)
    function sample(time) {
      player(time)
      return [...joints.Thumb[0].bone.position.toArray(), ...all.flatMap(j => j.bone.quaternion.toArray())]
    }
    const start = sample(0)
    const end = sample(targetTime)
    assert.notDeepEqual(start, end)
    assert.deepEqual(sample(3.7), end)
    assert.deepEqual(sample(duration), start)
    for (let i = 0; i <= 54; i++) {
      const t = i / 30
      const forward = sample(t)
      const reverse = sample(duration - t / 1.5)
      assert.ok(forward.every((v, j) => Math.abs(v - reverse[j]) < 1e-12))
    }
    assert.deepEqual(sample(targetTime), end)
  }
})
