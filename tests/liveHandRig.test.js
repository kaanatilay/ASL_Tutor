import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Quaternion, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { getPalmPose } from '../src/palmPose.js'
import { getFingerReference } from '../src/indexFingerPose.js'
import { getThumbMeasurement, getThumbTargets, advanceThumbCalibration, createThumbCalibration } from '../src/thumbPose.js'
import { modelSide, thumbForModel, fingerBaseTarget, wristPosition } from '../src/liveHandRig.js'

// Exercise the exported bone rolls, including the thumb's unusual bind axes.
const bytes = readFileSync(new URL('../public/models/asl_hand_v2.glb', import.meta.url))
const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
const rest = name => scene.getObjectByName(name).quaternion.clone()
const up = new Vector3(0, 1, 0)
const turn = new Quaternion().setFromAxisAngle(new Vector3(1, 2, 3).normalize(), 1.1)

// Hand-authored planar anchors keep rotation independent of the test finger.
function sample(side, fan, thumb) {
  const points = Array.from({ length: 21 }, () => new Vector3())
  for (const [i, x] of [[5, 3], [9, 1], [13, -1], [17, -3]]) points[i].set(x, 9, 0)
  points[6].copy(points[5]).add(new Vector3(fan, 4, 0))
  points[1].set(2, 3, .5)
  for (let i = 0; i < 3; i++) points[i + 2].copy(points[i + 1]).add(thumb)
  for (const p of points) {
    if (side === 'Right') p.x *= -1
    p.applyQuaternion(turn).negate()
  }
  return { handedness: side, landmarks: points, worldLandmarks: points }
}

for (const side of ['Right', 'Left']) {
  test(side + ' hand spreads, closes and curls with the palm rotated', () => {
    for (const fan of [-.25, 0, 1.6]) {
      const input = sample(side, fan, new Vector3(2, 2, 0))
      const pose = getPalmPose(input)
      const reference = getFingerReference(input, pose.rotation)
      const reflection = modelSide(pose.side)
      assert.equal(reflection, side === 'Right' ? -1 : 1)
      const target = fingerBaseTarget(rest('Index_1'), reference, reflection, 0)
      const direction = up.clone().applyQuaternion(target)
      assert.ok(Math.abs(direction.x / direction.y - fan / 4) < 1e-5)
      const curl = fingerBaseTarget(rest('Index_1'), null, reflection, Math.PI / 2)
      assert.ok(up.clone().applyQuaternion(curl).z > .99)
    }
  })

  test(side + ' open-thumb calibration survives opposition without mutating calibration', () => {
    const state = createThumbCalibration()
    const open = sample(side, 0, new Vector3(2, 2, .2))
    const measurement = getThumbMeasurement(open, getPalmPose(open).rotation)
    for (let t = 0; t <= 1200; t += 60) advanceThumbCalibration(state, { measurement, timestamp: t, now: t })
    assert.ok(state.neutral)
    const original = structuredClone(state.neutral)
    const folded = sample(side, 0, new Vector3(-1, 2, 1))
    const input = getThumbMeasurement(folded, getPalmPose(folded).rotation)
    const rotations = [1, 2, 3].map(i => rest('Thumb_' + i))
    const targets = getThumbTargets(thumbForModel(input), thumbForModel(state.neutral), rotations)
    const parent = new Quaternion()
    for (const q of targets) {
      parent.multiply(q)
      assert.ok(up.clone().applyQuaternion(parent).distanceTo(new Vector3(-1, 2, 1).normalize()) < 1e-5)
    }
    assert.deepEqual(state.neutral, original)
  })
}

test('wrist stays fixed during rotations away from room boundaries', () => {
  const position = offset => wristPosition({ x: .5, y: .5 }, { width: 8, height: 7 }, { x: 1, y: 2 }, offset)
  assert.ok(position(new Vector3(1, .5, 0)).distanceTo(position(new Vector3(-1, 0, 0))) < 1e-6)
  assert.equal(position(new Vector3(8, 0, 0)).x, 2.85 - 8)
})

test('demo framing starts centered and replays relative wrist travel consistently after seeking', () => {
  const anchor = { x: .8, y: .3 }
  const position = wrist => wristPosition(wrist, { width: 6, height: 5 },
    { x: 1, y: 1.4 }, new Vector3(.3, .65, 0), anchor)
  const start = position(anchor)
  const moved = position({ x: .7, y: .4 })
  assert.ok(Math.abs(start.x + .3) < 1e-6)
  assert.ok(moved.x > start.x && moved.y < start.y)
  assert.deepEqual(position(anchor), start)
})
