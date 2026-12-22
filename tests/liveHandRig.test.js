import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Quaternion, Triangle, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { getPalmPose } from '../src/palmPose.js'
import { getFingerReference } from '../src/indexFingerPose.js'
import { getThumbMeasurement, getThumbTargets, advanceThumbCalibration, createThumbCalibration } from '../src/thumbPose.js'
import {
  modelSide, thumbForModel, placeThumbBesideIndex, alignExtendedFingers, closeFist, fingerBaseTarget,
  wristPosition, softenPinkyBase, softenThumbWeb, prepareThumbPad, prepareMiddleSurface, prepareWebRelief,
} from '../src/liveHandRig.js'

// Exercise the exported bone rolls, including the thumb's unusual bind axes.
const bytes = readFileSync(new URL('../public/models/asl_hand_v2.glb', import.meta.url))
const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
const rest = name => scene.getObjectByName(name).quaternion.clone()
const up = new Vector3(0, 1, 0)
const turn = new Quaternion().setFromAxisAngle(new Vector3(1, 2, 3).normalize(), 1.1)

// Isolate thumb placement in the palm plane. Gap is measured in palm widths
// so the same pose should give the same correction at any tracking scale.
function placementCase(gap, bend = 90, tip = 20, scale = 1, fingers) {
  const points = []
  points[3] = new Vector3(-gap * scale, 0, 0)
  points[5] = new Vector3()
  points[17] = new Vector3(scale, 0, 0)
  const rotations = [34, -10, tip].map(angle =>
    new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -angle * Math.PI / 180))
  const origin = new Vector3(1, 2, 3)
  const result = placeThumbBesideIndex(rotations, points, bend * Math.PI / 180, origin, fingers)
  return { result, rotations, origin }
}

test('upright thumb approaches a curled index without changing the local tip bend', () => {
  const { result, rotations, origin } = placementCase(.4)
  assert.deepEqual(origin.toArray(), [1, 2, 3])
  assert.deepEqual(result.position.toArray(), [-.5, 2, 7])
  assert.deepEqual(result, placementCase(.4, 90, 20, .08).result)
  assert.ok(Math.abs(result.rotations[0].angleTo(rotations[0]) - 5 * Math.PI / 180) < 1e-6)
  assert.ok(Math.abs(result.rotations[1].angleTo(rotations[1]) - 7.5 * Math.PI / 180) < 1e-6)
  assert.equal(result.rotations[2], rotations[2])
})

test('an upright outward thumb beside folded fingers reaches the V2 contact pose', () => {
  const folded = curledHand([85, 90, 0])
  const { result } = placementCase(.4, 90, 20, 1, folded)
  // Measure each segment in the palm plane, including the parent's turn.
  const parent = new Quaternion()
  const headings = result.rotations.map(q => {
    const v = up.clone().applyQuaternion(parent.multiply(q))
    return Math.atan2(v.x, v.y) * 180 / Math.PI
  })
  assert.ok(Math.abs(headings[0] - 25.7) < 1e-6)
  assert.ok(Math.abs(headings[1] - 13.4) < 1e-6)
  assert.ok(Math.abs(headings[2] - headings[1] - 55) < 1e-6)
  assert.deepEqual(result, placementCase(.4, 90, 20, .08, curledHand([85, 90, 70])).result)
})

test('outward emphasis releases for a straight tip, spread thumb or raised finger', () => {
  const folded = curledHand([85, 90, 0])
  const pointing = curledHand([85, 90, 0])
  pointing[1].bends = [0, 0, 0]
  for (const [gap, tip, fingers] of [[.4, 0, folded], [.4, -60, folded], [.65, 20, folded], [.4, 20, pointing]]) {
    assert.deepEqual(placementCase(gap, 90, tip, 1, fingers).result, placementCase(gap, 90, tip).result)
  }
  // A small change in thumb spread should not snap the tip into place.
  let previous
  for (let i = 0; i <= 250; i++) {
    const { rotations } = placementCase(.4 + i / 1000, 90, 20, 1, folded).result
    if (previous) assert.ok(rotations.every((q, j) => q.angleTo(previous[j]) < Math.PI / 180))
    previous = rotations
  }
})

test('outside placement requires a forward crossing thumb and curled fingers in palm space', () => {
  // Same thumb directions and fist in each case. Change only the measured
  // depth ordering, palm orientation or finger extension.
  const rotations = [
    new Vector3(.4, .83, .39), new Vector3(-.15, .93, .34), new Vector3(-.86, .5, .03),
  ]
  const parent = new Quaternion()
  const pose = rotations.map(direction => {
    const q = new Quaternion().setFromUnitVectors(up, direction.normalize().applyQuaternion(parent.clone().invert()))
    parent.multiply(q)
    return q
  })
  const origin = new Vector3(26, 14, 5)
  const solve = (depth, rotation, fingers = curledHand([85, 95, 70])) => {
    const points = Array.from({ length: 18 }, () => new Vector3())
    points[17].x = 1
    points[4].z = -depth
    points.forEach(p => p.applyQuaternion(rotation))
    return placeThumbBesideIndex(pose, points, 1.5, origin, fingers, rotation)
  }
  for (const rotation of [new Quaternion(), turn]) {
    assert.equal(solve(-.1, rotation).rotations, pose)
    assert.equal(solve(0, rotation).position, origin)
    assert.equal(solve(.1, rotation, curledHand([5, 8, 0])).rotations, pose)
    const outside = solve(.1, rotation)
    const tip = outside.position.clone()
    const frame = new Quaternion()
    outside.rotations.forEach((q, i) => {
      tip.addScaledVector(up.clone().applyQuaternion(frame.multiply(q)), [42, 31, 23][i])
    })
    assert.ok(tip.z > 52 && tip.x < 12)
    assert.ok(solve(.0125, rotation).position.distanceTo(origin) < outside.position.distanceTo(origin))
  }
})

test('placement fades with thumb spread and releases for an open index or folded thumb', () => {
  const partial = placementCase(.52).result.position.z
  assert.ok(partial > 3 && partial < 7)
  for (const { result, origin, rotations } of [
    placementCase(.65), placementCase(.4, 20), placementCase(.4, 90, -60),
    placementCase(.4, 90, 20, 0),
  ]) {
    assert.equal(result.position, origin)
    assert.equal(result.rotations, rotations)
  }
})

// Give the V2 thumb a straight 3D estimate and a separately controlled
// visible tip bend. Project to a non-square frame to catch aspect errors.
function tipCase(bend, reflection = -1, rotation = new Quaternion(), pixels = 40) {
  const direction = new Vector3(.45, .87, .2).normalize()
  const measurement = { direction: direction.toArray(), bends: [0, 0],
    segments: [1, 2, 3].map(() => direction.toArray()) }
  const bind = [1, 2, 3].map(i => rest('Thumb_' + i))
  const camera = v => v.setX(v.x * reflection).applyQuaternion(rotation)
  const middle = camera(direction.clone())
  const tip = middle.clone().applyAxisAngle(new Vector3(0, 0, 1), -reflection * bend * Math.PI / 180)
  const landmarks = [null, null, { x: .5, y: .5 }]
  for (const v of [middle, tip]) {
    const p = landmarks.at(-1)
    landmarks.push({ x: p.x - pixels * v.x / 1280, y: p.y - pixels * v.y / 720 })
  }
  const view = { landmarks, rotation, reflection, width: 1280, height: 720 }
  const solve = image => getThumbTargets(measurement, null, bind, image)
  const endpoint = targets => camera(up.clone().applyQuaternion(
    targets.reduce((parent, joint) => parent.multiply(joint), new Quaternion())))
  return { solve, view, tip, endpoint }
}

test('outward tip recovery follows either hand through wrist roll without changing depth or earlier joints', () => {
  for (const side of [-1, 1]) for (const roll of [0, 1.2, -2.8]) {
    const rotation = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), roll)
    const { solve, view, tip, endpoint } = tipCase(22, side, rotation)
    const before = solve(), after = solve(view)
    assert.deepEqual(after.slice(0, 2), before.slice(0, 2))
    assert.ok(endpoint(after).distanceTo(tip) < 1e-6)
    assert.ok(Math.abs(endpoint(after).z - endpoint(before).z) < 1e-6)
  }
})

test('outward thumb assistance fades in and limits large corrections', () => {
  // Halfway through the 8–12 degree confidence range, apply half the bend.
  for (const [visible, expected] of [[7, 0], [10, 5], [12, 12], [33, 25]]) {
    const { solve, view, endpoint } = tipCase(visible)
    const actual = endpoint(solve(view))
    assert.ok(actual.distanceTo(tipCase(expected).tip) < 1e-6)
  }
})

test('straight, inward, tiny, missing and edge-on observations keep the original thumb targets', () => {
  const edge = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2)
  for (const { solve, view } of [tipCase(0), tipCase(-20), tipCase(20, 1, edge), tipCase(20, -1, undefined, 3)]) {
    assert.deepEqual(solve(view), solve())
  }
  const { solve, view } = tipCase(20)
  assert.deepEqual(solve({ ...view, landmarks: [] }), solve())
  assert.deepEqual(solve({ ...view, height: 0 }), solve())
})

test('V2 web correction redistributes only shared thumb and palm weights', () => {
  const original = scene.getObjectByName('Hand')
  const hand = original.clone()
  hand.geometry = original.geometry.clone()
  const before = original.geometry.attributes.skinWeight
  const { skinIndex, skinWeight, position } = hand.geometry.attributes
  softenThumbWeb(hand)
  let front = 0, back = 0
  for (let i = 0; i < position.count; i++) {
    let delta = 0
    for (let j = 0; j < skinWeight.itemSize; j++) {
      const old = before.getComponent(i, j)
      const value = skinWeight.getComponent(i, j)
      if (old === value) continue
      const name = hand.skeleton.bones[skinIndex.getComponent(i, j)].name
      assert.ok(name === 'Palm' || name === 'Thumb_1')
      assert.ok(old > 0 && value >= 0 && value <= 1)
      delta += value - old
      if (position.getY(i) > .01) front++
      if (position.getY(i) < 0) back++
    }
    assert.ok(Math.abs(delta) < 1e-6)
  }
  assert.ok(front > 0 && back > 0)
  hand.geometry.dispose()
})

test('the palm-side crease keeps its point order through the B2 thumb sweep', async () => {
  // Pose an independent skeleton. These adjacent vertices on the shipped V2
  // web reversed order near full opposition before the weight adjustment.
  const { scene: model } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
  const hand = model.getObjectByName('Hand')
  softenThumbWeb(hand)
  const updatePad = prepareThumbPad(hand)
  const thumb = model.getObjectByName('Thumb_1')
  const start = thumb.quaternion.clone()
  const direction = new Vector3(6.69, 36.16, 20.29).normalize()
  const end = new Quaternion().setFromUnitVectors(up.clone().applyQuaternion(start), direction).multiply(start)
  const x = index => hand.getVertexPosition(index, new Vector3()).x
  for (let step = 0; step <= 20; step++) {
    thumb.quaternion.slerpQuaternions(start, end, step / 20)
    updatePad(thumb.quaternion)
    model.updateMatrixWorld(true)
    assert.ok(x(10395) > x(10396) && x(10396) > x(10397))
  }
})

test('V2 thumb pad follows opposition continuously and returns to rest on seek', () => {
  // Use a private copy of the shipped geometry so other tests keep the original.
  const hand = scene.getObjectByName('Hand').clone()
  hand.geometry = hand.geometry.clone()
  const update = prepareThumbPad(hand)
  const start = rest('Thumb_1')
  const end = new Quaternion().setFromUnitVectors(up, new Vector3(.1, .8, .6).normalize())
  const values = []
  for (let step = 0; step <= 100; step++) {
    update(start.clone().slerp(end, step / 100))
    values.push(hand.morphTargetInfluences[0])
  }
  assert.equal(values[0], 0)
  assert.equal(values[100], 1)
  assert.ok(values.every((v, i) => !i || (v >= values[i - 1] && v - values[i - 1] < .05)))
  update(start.clone().slerp(end, .5))
  assert.equal(hand.morphTargetInfluences[0], values[50])
  update(new Quaternion().setFromUnitVectors(up, new Vector3(.5, .87, 0).normalize()))
  assert.equal(hand.morphTargetInfluences[0], 0)
  update(start)
  assert.equal(hand.morphTargetInfluences[0], 0)
  hand.geometry.dispose()
})

test('web relief follows the displayed thumb across an open palm without moving bones', async () => {
  // Install all three shapes in viewer order on a private copy of the rig.
  const { scene: model } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
  const hand = model.getObjectByName('Hand')
  softenThumbWeb(hand)
  const pad = prepareThumbPad(hand)
  prepareMiddleSurface(hand)
  const relief = prepareWebRelief(hand)
  const index = { bone: model.getObjectByName('Index_1'), rest: rest('Index_1') }
  const thumb = model.getObjectByName('Thumb_1')
  const start = thumb.quaternion.clone()
  const direction = new Vector3(.16, .86, .48).normalize()
  const across = new Quaternion().setFromUnitVectors(up.clone().applyQuaternion(start), direction).multiply(start)

  // Sweep into B and verify the web fades in without disturbing the pad.
  let previous = 0
  for (let i = 0; i <= 100; i++) {
    const pose = start.clone().slerp(across, i / 100)
    thumb.quaternion.copy(pose)
    pad(pose)
    const amount = hand.morphTargetInfluences[0]
    relief(index)
    const [currentPad, middle, web] = hand.morphTargetInfluences
    assert.equal(currentPad, amount)
    assert.equal(middle, 0)
    assert.ok(thumb.quaternion.equals(pose))
    assert.ok(web >= previous && web - previous < .08)
    if (!i) assert.equal(web, 0)
    previous = web
  }
  assert.equal(previous, 1)
  // On the shipped V2 mesh these faces share the edge that formed an
  // 82-degree ridge on the back of the web in B2. Measure the posed skin,
  // since the crease is invisible in the joint rotations alone.
  model.updateMatrixWorld(true)
  const point = i => hand.getVertexPosition(i, new Vector3())
  const faceNormal = (a, b, c) => Triangle.getNormal(point(a), point(b), point(c), new Vector3())
  const left = faceNormal(18152, 407, 2456)
  const right = faceNormal(407, 19161, 2456)
  assert.ok(left.angleTo(right) < Math.PI / 6)

  index.bone.quaternion.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 1.4))
  relief(index)
  assert.equal(hand.morphTargetInfluences[2], 0)
  const { position, normal } = hand.geometry.morphAttributes
  assert.ok(position[2].array.some(v => v !== 0))
  assert.ok(normal[2].array.every(Number.isFinite))
})

test('middle ridge follows folded fingers independently of the thumb pad', async () => {
  // Pose a private V2 hand so the original skeleton stays in its bind pose.
  const { scene: model } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
  const hand = model.getObjectByName('Hand')
  const pad = prepareThumbPad(hand)
  const update = prepareMiddleSurface(hand)
  const fingers = Object.fromEntries(['Index', 'Middle', 'Ring'].map(name => [
    name, [1, 2, 3].map(i => {
      const bone = model.getObjectByName(name + '_' + i)
      return { bone, rest: bone.quaternion.clone() }
    }),
  ]))
  const bend = ({ bone, rest }, degrees) =>
    bone.quaternion.copy(rest).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), degrees * Math.PI / 180))
  pad(new Quaternion().setFromUnitVectors(up, new Vector3(.1, .8, .6).normalize()))
  update(fingers)
  assert.deepEqual(hand.morphTargetInfluences, [1, 0])

  // Curl only the tip from a relaxed A to a tight fist. The skin offset
  // should fade continuously without moving bones or changing thumb motion.
  for (const joints of Object.values(fingers)) {
    bend(joints[0], 88)
    bend(joints[1], 90)
  }
  let previous = 1
  for (let tip = 0; tip <= 80; tip++) {
    bend(fingers.Middle[2], tip)
    const pose = hand.skeleton.bones.map(b => b.quaternion.clone())
    update(fingers)
    const [thumb, amount] = hand.morphTargetInfluences
    assert.equal(thumb, 1)
    assert.ok(amount <= previous && previous - amount < .05)
    if (tip === 0) assert.equal(amount, 1)
    hand.skeleton.bones.forEach((bone, i) => assert.ok(bone.quaternion.equals(pose[i])))
    previous = amount
  }
  assert.equal(previous, 0)
  bend(fingers.Middle[2], 0)
  bend(fingers.Middle[0], 0)
  update(fingers)
  assert.equal(hand.morphTargetInfluences[1], 0)

  // Check the local offset and lighting on the actual model vertices.
  const { position } = hand.geometry.attributes
  const offset = hand.geometry.morphAttributes.position[1]
  assert.ok(hand.geometry.morphAttributes.normal[1].array.every(Number.isFinite))
  let max = 0
  for (let i = 0; i < offset.count; i++) {
    if (!offset.getY(i)) continue
    assert.ok(Math.abs(position.getX(i) * 1000 - 9) < 13)
    assert.ok(position.getY(i) < 0 && position.getZ(i) < -.085 && position.getZ(i) > -.140)
    max = Math.max(max, offset.getY(i))
  }
  assert.ok(max > .0025 && max < .002701)
})

test('thumb pad only offsets the lower palm and keeps the original skin weights', () => {
  const original = scene.getObjectByName('Hand')
  const hand = original.clone()
  hand.geometry = original.geometry.clone()
  prepareThumbPad(hand)
  const { position, skinWeight } = hand.geometry.attributes
  const { position: [offset], normal: [lighting] } = hand.geometry.morphAttributes
  assert.deepEqual(skinWeight.array, original.geometry.attributes.skinWeight.array)
  assert.deepEqual(position.array, original.geometry.attributes.position.array)
  assert.ok(lighting.array.every(Number.isFinite))
  assert.ok(hand.geometry.morphTargetsRelative)
  let affected = 0
  for (let i = 0; i < offset.count; i++) {
    if (!offset.getX(i)) continue
    affected++
    assert.ok(position.getX(i) > -.010 && position.getX(i) < .042)
    assert.ok(position.getZ(i) < -.006 && position.getZ(i) > -.063 && position.getY(i) > .003)
    assert.ok(offset.getX(i) < 0 && offset.getY(i) > 0 && offset.getZ(i) === 0)
  }
  assert.ok(affected > 0 && affected < position.count * .05)
  hand.geometry.dispose()
})

test('V2 pinky base correction only redistributes existing palm and first pinky bone weights', () => {
  // Use a private geometry copy so other pose tests keep the original asset.
  const original = scene.getObjectByName('Hand')
  const hand = original.clone()
  hand.geometry = original.geometry.clone()
  const { position, skinWeight, skinIndex } = hand.geometry.attributes
  const before = original.geometry.attributes.skinWeight
  softenPinkyBase(hand)
  let pad = 0, edge = 0
  for (let i = 0; i < position.count; i++) {
    let delta = 0
    for (let j = 0; j < skinWeight.itemSize; j++) {
      const value = skinWeight.getComponent(i, j)
      const old = before.getComponent(i, j)
      if (value === old) continue
      const name = hand.skeleton.bones[skinIndex.getComponent(i, j)].name
      assert.ok(name === 'Palm' || name === 'Pinky_1')
      assert.ok(old > 0 && value >= 0 && value <= 1)
      assert.ok(position.getX(i) < -.023 && position.getZ(i) >= -.101 && position.getZ(i) <= -.073)
      delta += value - old
      if (name === 'Pinky_1' && value < old) pad++
      if (name === 'Pinky_1' && value > old) edge++
    }
    assert.ok(Math.abs(delta) < 1e-6)
  }
  assert.ok(pad > 0 && edge > 0)
  hand.geometry.dispose()
})

// Synthetic parallel fingers with the noisy index curl seen in the B recordings.
function extendedHand(spacing = 1) {
  const points = []
  const fingers = [0, 1, 2, 3].map(i => {
    points[5 + 4 * i] = new Vector3(i, 0, 0)
    points[8 + 4 * i] = new Vector3(i * spacing, 4, 0)
    return { reference: [0, 1, 0], bends: [.15, .2, i === 0 ? .62 : 0] }
  })
  return { fingers, points }
}

test('extended fingers converge in V2 on both hands without changing measured input', () => {
  const { fingers, points } = extendedHand()
  for (const reflection of [-1, 1]) {
    const targets = alignExtendedFingers(fingers, points, reflection)
    assert.ok(targets[0].bends[2] < .07)
    const directions = ['Index', 'Middle', 'Ring', 'Pinky'].map((name, i) => {
      const target = fingerBaseTarget(rest(name + '_1'), targets[i].reference, reflection, 0)
      return up.clone().applyQuaternion(target).x
    })
    // In model space the index starts on positive X and moves toward the pinky.
    assert.ok(directions[0] < 0 && directions[3] > 0)
    assert.ok(directions.every((x, i) => !i || x > directions[i - 1]))
  }
  assert.deepEqual(fingers, extendedHand().fingers)
})

test('spacing fades the correction out, preserving deliberate spread and bent poses', () => {
  const { fingers, points } = extendedHand()
  const partial = alignExtendedFingers(fingers, extendedHand(1.26).points, -1)
  assert.ok(partial[0].bends[2] > .07 && partial[0].bends[2] < .62)
  assert.equal(alignExtendedFingers(fingers, extendedHand(1.6).points, -1), fingers)
  fingers[0].reference = [-.3, .95, 0]
  assert.equal(alignExtendedFingers(fingers, points, -1), fingers)
  fingers[0].reference = [0, 1, 0]
  fingers[1].bends = [.4, .8, .5]
  assert.equal(alignExtendedFingers(fingers, points, -1), fingers)
  fingers[1].bends = null
  assert.equal(alignExtendedFingers(fingers, points, -1), fingers)
})

// Use angles only, independent of the tracker and the availability of a
// projected sideways direction (which can disappear at a 90-degree curl).
function curledHand(degrees) {
  return Array.from({ length: 4 }, () => ({
    bends: degrees.map(angle => angle * Math.PI / 180), reference: null,
  }))
}

test('a fist closes all four fingers while preserving the original calibration inputs', () => {
  const input = curledHand([75, 85, 65])
  const result = closeFist(input)
  assert.deepEqual(input, curledHand([75, 85, 65]))
  result.forEach(({ bends, fistTurn }, i) => {
    assert.ok(bends.every((angle, j) => angle > input[i].bends[j]))
    assert.ok(bends.every((angle, j) => angle <= [90, 110, 85][j] * Math.PI / 180))
    const bind = rest(['Index_1', 'Middle_1', 'Ring_1', 'Pinky_1'][i])
    const straight = fingerBaseTarget(bind, null, -1, bends[0])
    const turned = fingerBaseTarget(bind, null, -1, bends[0], fistTurn)
    const shift = up.clone().applyQuaternion(turned).x - up.clone().applyQuaternion(straight).x
    assert.ok(i === 3 ? shift === 0 : shift < 0)
  })
})

test('partial curls, hooks, individual poses and missing measurements bypass fist closure', () => {
  for (const pose of [[0, 0, 0], [45, 65, 35], [15, 105, 75], [90, 110, 0]]) {
    const hand = curledHand([80, 95, 70])
    hand[1] = curledHand(pose)[0]
    assert.equal(closeFist(hand), hand)
  }
  const hand = curledHand([80, 95, 70])
  hand[3].bends = null
  assert.equal(closeFist(hand), hand)
  const { fingers, points } = extendedHand()
  const aligned = alignExtendedFingers(fingers, points, -1)
  assert.equal(closeFist(aligned), aligned)
})

test('folded fingers stay coordinated with straight tips pointing toward the wrist', () => {
  // Use uneven base and middle bends from the A1 pose with the tips relaxed.
  const hand = [[69, 92], [64, 97], [75, 87], [54, 74]].map(
    ([base, middle]) => curledHand([base, middle, 0])[0])
  const result = closeFist(hand)
  result.forEach(({ bends }, i) => {
    assert.equal(bends[2], 0)
    assert.ok(bends[0] > hand[i].bends[0])
    // A total bend near 180 degrees points down the palm.
    assert.ok(Math.abs(bends[0] + bends[1] - Math.PI) < 8 * Math.PI / 180)
  })
  assert.equal(closeFist(curledHand([30, 40, 0]))[0].fistTurn, undefined)
})

test('folded neighbors support a low middle-finger estimate without curling the tips', () => {
  // Hold A1's neighboring joints fixed while underestimating either middle
  // finger joint. A single curled pinky tip should not disable alignment.
  for (const middle of [[40, 79, 0], [58, 52, 3], [43, 71, 0]]) {
    const hand = [[69, 92, 8], middle, [75, 87, 12], [54, 74, 68]]
      .map(angles => curledHand(angles)[0])
    const result = closeFist(hand)
    assert.ok(result[1].bends[0] > 85 * Math.PI / 180)
    // Leveling can transfer some bend to the base. Check the combined
    // direction of the two joints instead of fixing the second angle.
    const [base, joint] = result[1].bends
    assert.ok(Math.abs(base + joint - Math.PI) < 8 * Math.PI / 180)
    result.forEach((finger, i) => assert.equal(finger.bends[2], hand[i].bends[2]))
  }
})

test('straight tips keep the V2 middle knuckle level and pointing down the palm', () => {
  // Measure the exported bones in the viewer's palm frame, in millimeters.
  const model = scene.clone()
  model.rotation.x = Math.PI / 2
  model.scale.setScalar(1000)
  for (const middle of [[64, 97], [35, 80], [58, 52]]) {
    const hand = [[69, 92], middle, [75, 87], [54, 74]].map(
      ([base, joint]) => curledHand([base, joint, 0])[0])
    const targets = closeFist(hand)
    const [index, center, ring] = ['Index', 'Middle', 'Ring'].map((name, i) => {
      const { bends, fistTurn } = targets[i]
      const bone = model.getObjectByName(name + '_1')
      bone.quaternion.copy(fingerBaseTarget(rest(bone.name), null, -1, bends[0], fistTurn))
      return model.getObjectByName(name + '_2').getWorldPosition(new Vector3()).y
    })
    assert.ok(Math.abs(center - (index + ring) / 2) < 1)
    // At 30 degrees leveling fades but neighbor support is unchanged.
    // The other three straight tips still prevent tight closure.
    hand[1].bends[2] = 30 * Math.PI / 180
    const [base, joint] = closeFist(hand)[1].bends
    const [lowered, compensated] = targets[1].bends
    assert.ok(lowered > base)
    assert.ok(Math.abs(lowered + compensated - base - joint) < 1e-8)
  }
})

test('neighbor support releases for extension, hooks and a second raised finger', () => {
  for (const middle of [[0, 0, 0], [10, 90, 0], [75, 12, 0]]) {
    const hand = curledHand([70, 85, 0])
    hand[1] = curledHand(middle)[0]
    assert.equal(closeFist(hand), hand)
  }
  const hand = curledHand([70, 85, 0])
  hand[1] = curledHand([40, 79, 0])[0]
  hand[0] = curledHand([0, 0, 0])[0]
  assert.equal(closeFist(hand), hand)
})

test('relaxing only the tips releases tight curl without dropping knuckle alignment', () => {
  let previous
  for (let step = 650; step >= 0; step--) {
    const result = closeFist(curledHand([70, 85, step / 10]))
    const angles = result.flatMap(f => [...f.bends, f.fistTurn])
    if (previous) assert.ok(angles.every((x, i) => Math.abs(x - previous[i]) < Math.PI / 180))
    assert.ok(result.every(f => f.bends[0] > 75 * Math.PI / 180))
    previous = angles
  }
})

test('closing and reopening follow a continuous path through the fist blend', () => {
  // Sweep the same inputs in both directions. No frame history is required
  // for a demo seek, and small changes should not cause a jump in rotation.
  const path = []
  for (let step = 0; step <= 1000; step++) {
    const hand = curledHand([75, 85, 65].map(angle => angle * step / 1000))
    const targets = closeFist(hand)
    const rotations = targets.flatMap(f => [...f.bends, f.fistTurn ?? 0])
    if (step) assert.ok(rotations.every((x, j) => Math.abs(x - path[step - 1][j]) < Math.PI / 180))
    path.push(rotations)
  }
  for (let step = 1000; step >= 0; step--) {
    const hand = curledHand([75, 85, 65].map(angle => angle * step / 1000))
    assert.deepEqual(closeFist(hand).flatMap(f => [...f.bends, f.fistTurn ?? 0]), path[step])
  }
})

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
