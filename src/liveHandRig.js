import { BufferAttribute, BufferGeometry, MathUtils, Quaternion, Vector3 } from 'three'

const up = new Vector3(0, 1, 0)
const across = new Vector3(1, 0, 0)
const normal = new Vector3(0, 0, 1)

// Rebalance the existing thumb/palm blend once, before V2's first render.
// Coordinates below are millimetres in the exported hand's unmirrored pose.
export function softenThumbWeb(hand) {
  if (!hand?.isSkinnedMesh) return
  const { position, skinIndex, skinWeight } = hand.geometry.attributes
  const { bones } = hand.skeleton
  const palm = bones.findIndex(bone => bone.name === 'Palm')
  const thumb = bones.findIndex(bone => bone.name === 'Thumb_1')
  const { smoothstep } = MathUtils

  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i) * 1000
    const height = -position.getZ(i) * 1000
    const depth = position.getY(i) * 1000
    if (height <= 35 || height >= 89) continue

    // A point can have up to four influences, in any order. Never borrow
    // weight from the index, the other thumb joints or unshared palm skin.
    let palmSlot = -1, thumbSlot = -1
    for (let j = 0; j < skinWeight.itemSize; j++) {
      if (!skinWeight.getComponent(i, j)) continue
      const bone = skinIndex.getComponent(i, j)
      if (bone === palm) palmSlot = j
      if (bone === thumb) thumbSlot = j
    }
    if (palmSlot < 0 || thumbSlot < 0) continue
    const p = skinWeight.getComponent(i, palmSlot)
    const t = skinWeight.getComponent(i, thumbSlot)

    // Smooth elliptical falloffs around folds seen in V2's opposition sweep.
    // At the index end, ease the steep change in thumb weight by moving
    // the two sides of the crease in opposite directions.
    const falloff = (cx, cy, rx, ry) =>
      Math.exp(-(((x - cx) / rx) ** 2 + ((height - cy) / ry) ** 2))
    const front = smoothstep(depth, 1, 10) * smoothstep(x, 12, 18) *
      smoothstep(height, 48, 56) * (1 - smoothstep(height, 81, 89))
    const crease = .011 * (29 - x) * falloff(29, 73, 7, 8)

    // Let the skin beside the thumb follow its base a little farther.
    // The back of the web needs a broader transition when making an A.
    const back = (1 - smoothstep(depth, -4, 1)) *
      smoothstep(height, 35, 46) * (1 - smoothstep(height, 67, 77))
    const support = .2 * p * (front * falloff(42, 60, 8, 7) + back * falloff(38, 57, 8, 12))
    const transfer = MathUtils.clamp(front * crease + support, -t, p)
    skinWeight.setComponent(i, thumbSlot, t + transfer)
    skinWeight.setComponent(i, palmSlot, p - transfer)
  }
}

// V2's local thumb axis points away from the palm at rest. Require both
// inward travel and forward lift so simply bringing the thumb up beside
// the index (as in A) doesn't inflate the pad.
function thumbPadAmount(rotation) {
  const direction = up.clone().applyQuaternion(rotation)
  return MathUtils.smoothstep(-direction.x, -.75, -.15) * MathUtils.smoothstep(direction.z, .15, .45)
}

// Build a relative morph target once per loaded hand. Three.js applies these
// offsets before skinning, so the pad rolls with the existing bones. Only
// the blend amount needs updating as the thumb moves.
export function prepareThumbPad(hand) {
  const geometry = hand?.geometry
  if (!hand?.isSkinnedMesh || geometry.morphAttributes.position) return
  const { position } = geometry.attributes
  const offset = new BufferAttribute(new Float32Array(position.count * 3), 3)
  const { smoothstep } = MathUtils
  for (let i = 0; i < position.count; i++) {
    // Millimetres in the unmirrored V2 bind pose. Fade out at the wrist,
    // below the web, across the palm and away from its front surface.
    const x = position.getX(i) * 1000
    const height = -position.getZ(i) * 1000
    const depth = position.getY(i) * 1000
    const widthMask = smoothstep(x, -10, 18) * (1 - smoothstep(x, 29, 42))
    const heightMask = smoothstep(height, 6, 40) * (1 - smoothstep(height, 40, 63))
    const pad = widthMask * heightMask * smoothstep(depth, 3, 14)
    offset.setXYZ(i, -.0035 * pad, .003 * pad, 0)
  }
  const slot = addSurfaceOffset(hand, offset)
  return rotation => { hand.morphTargetInfluences[slot] = thumbPadAmount(rotation) }
}

// Ease the pull on the front of V2's web when the thumb lies across an
// open palm. Only the skin follows a smaller turn, never the actual bones.
export function prepareWebRelief(hand) {
  if (!hand?.isSkinnedMesh) return
  const { bones } = hand.skeleton
  const root = bones.find(bone => bone.name === 'Thumb_1')
  if (!root) return
  const { position, skinIndex, skinWeight } = hand.geometry.attributes
  const offset = new BufferAttribute(new Float32Array(position.count * 3), 3)
  const { smoothstep } = MathUtils

  // Bake a relative shape from the two recorded B directions. Work in palm
  // coordinates, in mm, around the model's thumb pivot. Compare the full
  // swing with 70% of it to estimate the pull to remove at each point.
  const start = up.clone().applyQuaternion(root.quaternion)
  const swing = new Quaternion().setFromUnitVectors(start, new Vector3(.19, .84, .51).normalize())
  const reduced = new Quaternion().slerp(swing, .7)
  const pivot = new Vector3(26, 29, 5)
  const followsThumb = bones.map(bone => bone.name.startsWith('Thumb_'))
  const outer = []
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i) * 1000
    const height = -position.getZ(i) * 1000
    const depth = position.getY(i) * 1000
    const mask = smoothstep(depth, -4, 9) * smoothstep(height, 35, 63) *
      (1 - smoothstep(height, 80, 103)) * smoothstep(x, 5, 24) * (1 - smoothstep(x, 36, 54))
    // Include an 18 mm margin around the contour region for averaging.
    const nearby = x >= 1 && x < 75 && height >= 15 && height < 130 && depth < 32
    if (!nearby && !mask) continue
    let weight = 0
    for (let j = 0; j < skinWeight.itemSize; j++) {
      if (followsThumb[skinIndex.getComponent(i, j)]) weight += skinWeight.getComponent(i, j)
    }
    if (nearby) outer.push({ i, x, height, depth, weight })
    if (!weight || !mask) continue
    // The renderer rotates the offset with the skin. Undo the estimated
    // share of that rotation before converting back to mesh axes and meters.
    const point = new Vector3(x, height, depth).sub(pivot)
    const shift = point.clone().applyQuaternion(reduced).sub(point.applyQuaternion(swing))
    shift.applyQuaternion(new Quaternion().slerp(swing, weight).invert())
    shift.multiplyScalar(.0009 * weight * mask)
    offset.setXYZ(i, shift.x, shift.z, -shift.y)
  }
  roundOuterPalm(outer, offset, pivot, swing)
  const slot = addSurfaceOffset(hand, offset)
  return index => {
    if (!index) return
    // Read displayed rotations so live smoothing and demo seeks both work.
    // Release as the thumb spreads or the index curls into a fist.
    const direction = up.clone().applyQuaternion(root.quaternion)
    const open = 1 - smoothstep(index.rest.angleTo(index.bone.quaternion), .4, .65)
    hand.morphTargetInfluences[slot] = open * smoothstep(direction.z, .2, .45) *
      (1 - smoothstep(direction.x, .25, .47))
  }
}

// Across the back of the web, abrupt changes in thumb influence leave a
// ledge below the index. Average the pull over nearby rest-space points,
// keeping the sculpted surface and the original bone weights intact.
function roundOuterPalm(points, offset, pivot, swing) {
  const { smoothstep } = MathUtils
  const radiusSq = 18 ** 2
  for (const { i, x, height, depth, weight } of points) {
    // Reach slightly farther around the index base, but keep the earlier
    // correction on the palm-facing crease below it.
    const frontEdge = 10 + 4 * smoothstep(height, 82, 96)
    // Carry part of the smoothing around the thumb-side hollow. Blend it
    // into the front cutoff so there is no hard boundary between the two.
    const side = .6 * smoothstep(x, 28, 38) * (1 - smoothstep(depth, 13, 21))
    const mask = smoothstep(x, 19, 35) * (1 - smoothstep(x, 45, 57)) *
      smoothstep(height, 33, 54) * (1 - smoothstep(height, 92, 112)) *
      (1 - smoothstep(depth, 2, frontEdge) * (1 - side))
    if (!mask) continue

    // Nearby points contribute more. Fade to zero at the radius to avoid
    // creating a new edge as points enter or leave the neighborhood.
    let total = 0, pull = 0
    for (const p of points) {
      const distanceSq = (p.x - x) ** 2 + (p.height - height) ** 2 + (p.depth - depth) ** 2
      if (distanceSq >= radiusSq) continue
      const influence = (1 - distanceSq / radiusSq) ** 2
      total += influence
      pull += influence * p.weight
    }
    // Bake only the difference into the same pose-dependent web shape.
    // Each point includes itself, so total is always positive.
    const point = new Vector3(x, height, depth).sub(pivot)
    const shift = point.clone().applyQuaternion(swing).sub(point)
    shift.applyQuaternion(new Quaternion().slerp(swing, weight).invert())
    shift.multiplyScalar(.001 * mask * (pull / total - weight))
    offset.setXYZ(i, offset.getX(i) + shift.x, offset.getY(i) + shift.z, offset.getZ(i) - shift.y)
  }
}

// The folded middle finger's visible ridge sits above its second knuckle.
// Move only the back of the first segment toward the palm side. Skinning
// turns this into a downward shift when the finger folds over the palm.
export function prepareMiddleSurface(hand) {
  if (!hand?.isSkinnedMesh) return
  const { position } = hand.geometry.attributes
  const offset = new BufferAttribute(new Float32Array(position.count * 3), 3)
  const { smoothstep, radToDeg } = MathUtils
  for (let i = 0; i < position.count; i++) {
    // V2 bind coordinates in mm. Feather the edges across the knuckle
    // and stop before the second joint and the front of the finger.
    const x = position.getX(i) * 1000
    const height = -position.getZ(i) * 1000
    const depth = position.getY(i) * 1000
    const width = 1 - smoothstep(Math.abs(x - 9), 2, 13)
    const length = smoothstep(height, 85, 102) * (1 - smoothstep(height, 106, 140))
    offset.setY(i, .0027 * width * length * (1 - smoothstep(depth, -9, 0)))
  }
  const slot = addSurfaceOffset(hand, offset)

  // Read the rendered rotations after live smoothing or a demo seek.
  // Release the correction for a raised finger or a tightly curled tip.
  const bend = joint => radToDeg(joint.rest.angleTo(joint.bone.quaternion))
  return ({ Index, Middle, Ring }) => {
    if (!Index[0] || !Ring[0] || !Middle.every(Boolean)) return
    const folded = Math.min(bend(Index[0]), bend(Middle[0]), bend(Ring[0]))
    hand.morphTargetInfluences[slot] = smoothstep(folded, 50, 80) *
      smoothstep(bend(Middle[1]), 45, 75) * (1 - smoothstep(bend(Middle[2]), 12, 50))
  }
}

// Register independent relative shapes during loading, before posing the hand.
function addSurfaceOffset(hand, offset) {
  const { geometry } = hand
  const { position } = geometry.attributes
  // Compute the change in surface normals for lighting. Subtract the same
  // calculation at rest to preserve Blender's original shading elsewhere.
  const surface = new BufferGeometry()
  const points = position.clone()
  surface.setIndex(geometry.index)
  surface.setAttribute('position', points)
  surface.computeVertexNormals()
  const normals = surface.attributes.normal.clone()
  for (let i = 0; i < position.count; i++) {
    points.setXYZ(i, points.getX(i) + offset.getX(i), points.getY(i) + offset.getY(i),
      points.getZ(i) + offset.getZ(i))
  }
  surface.computeVertexNormals()
  for (let i = 0; i < normals.array.length; i++) {
    normals.array[i] = surface.attributes.normal.array[i] - normals.array[i]
  }
  surface.dispose()
  geometry.morphTargetsRelative = true
  const shapes = geometry.morphAttributes
  shapes.position ??= []
  shapes.normal ??= []
  const slot = shapes.position.length
  shapes.position.push(offset)
  shapes.normal.push(normals)
  hand.updateMorphTargets()
  return slot
}

// Apply once to each freshly loaded V2 hand. Skin weights control how much a
// surface point follows each bone. Only redistribute the existing palm/pinky
// share at the knuckle, leaving joint motion and the other influences intact.
export function softenPinkyBase(hand) {
  if (!hand?.isSkinnedMesh) return
  const { position, skinIndex, skinWeight } = hand.geometry.attributes
  const { bones } = hand.skeleton
  const palm = bones.findIndex(bone => bone.name === 'Palm')
  const pinky = bones.findIndex(bone => bone.name === 'Pinky_1')
  if (palm < 0 || pinky < 0) return

  for (let i = 0; i < position.count; i++) {
    // V2 bind coordinates in millimetres, before the viewer mirrors the hand.
    const outside = -position.getX(i) * 1000
    const height = -position.getZ(i) * 1000
    const depth = position.getY(i) * 1000
    if (outside <= 23 || height < 73 || height > 101 || depth <= -5) continue

    let palmSlot = -1, pinkySlot = -1
    for (let j = 0; j < skinWeight.itemSize; j++) {
      if (!skinWeight.getComponent(i, j)) continue
      const bone = skinIndex.getComponent(i, j)
      if (bone === palm) palmSlot = j
      if (bone === pinky) pinkySlot = j
    }
    if (palmSlot < 0 || pinkySlot < 0) continue

    // Anchor the fleshy pad to the palm. On the outer edge, replace the
    // abrupt weight change with a gradual curve so the skin doesn't fold.
    const { smoothstep, lerp } = MathUtils
    const pad = smoothstep(outside, 23, 28) * smoothstep(depth, 1, 10) * (1 - smoothstep(height, 80, 95))
    const edge = smoothstep(outside, 33, 40) * smoothstep(depth, -5, 3)
    const finger = skinWeight.getComponent(i, pinkySlot)
    const share = finger + skinWeight.getComponent(i, palmSlot)
    const adjusted = lerp(finger * (1 - .6 * pad), Math.min(share, smoothstep(height, 76, 101)), edge)
    skinWeight.setComponent(i, pinkySlot, adjusted)
    skinWeight.setComponent(i, palmSlot, share - adjusted)
  }
}

// Ease small errors slowly and follow larger movements faster. Rates are per
// second. The two regions meet at the same distance even across a long frame.
export function motionBlend(delta, distance, channel) {
  if (channel === 'demo') return 1
  if (delta <= 0 || distance <= 0) return 0
  // Angles are radians. Wrist distance is measured in scene units.
  const joint = channel === 'joint'
  const boundary = channel === 'wrist' ? .08 : MathUtils.degToRad(joint ? 5 : 3)
  const fast = joint ? 24 : 19
  const slow = joint ? 11 : 8
  const catchUp = distance > boundary ? Math.min(delta, Math.log(distance / boundary) / fast) : 0
  return 1 - Math.exp(-fast * catchUp - slow * (delta - catchUp))
}

// Use the shortest rotation to the target. A demo seek always takes the
// recorded orientation immediately, regardless of the previous frame.
export function followRotation(current, target, delta, channel) {
  if (channel === 'demo') return current.copy(target)
  return current.slerp(target, motionBlend(delta, current.angleTo(target), channel))
}

// The original palm frame defines thumbward as negative X. V2 was sculpted
// thumbward-positive, so both its world reflection and local inputs must flip.
export function modelSide(palmSide) {
  return -palmSide
}

// Keep calibration in tracker space, including its open-thumb gate. Reflect
// a copy so repeated frames never alter the stored tracker reference.
export function thumbForModel(measurement) {
  if (!measurement) return measurement
  const mirror = ([x, y, z]) => [-x, y, z]
  return { ...measurement, segments: measurement.segments.map(mirror),
    direction: mirror(measurement.direction), root: measurement.root && mirror(measurement.root) }
}

// V2 leaves space beside a curled index even when the tracked thumb is
// tucked alongside it. Return the original targets for spread thumbs, open
// fingers and thumbs crossing the fist. Distances are relative to palm width.
export function placeThumbBesideIndex(rotations, points, indexBend, restPosition, fingers, palmRotation) {
  const unchanged = { rotations, position: restPosition }
  if (!Number.isFinite(indexBend) || ![3, 5, 17].every(i => points?.[i])) return unchanged
  const index = new Vector3().copy(points[5])
  const width = index.distanceTo(points[17])
  const gap = index.distanceTo(points[3]) / width
  if (width < 1e-5 || !Number.isFinite(gap)) return unchanged

  // Use calibrated directions in V2's palm frame. The viewer mirrors both
  // the attachment and the bones together for the opposite hand.
  const [base, knuckle, tip] = rotations
  const first = up.clone().applyQuaternion(base)
  const second = up.clone().applyQuaternion(knuckle).applyQuaternion(base)
  const last = up.clone().applyQuaternion(tip).applyQuaternion(knuckle).applyQuaternion(base)
  const { smoothstep, degToRad } = MathUtils
  // Compare the tracked tip with the index knuckle along the palm normal.
  // Camera coordinates are reversed by the viewer. A tip behind the fingers
  // (or missing depth evidence) must not be pulled out of a tucked pose.
  if (palmRotation && points[4] && points[6] && fingers?.length === 4 && fingers.every(f => f.bends)) {
    const forward = normal.clone().applyQuaternion(palmRotation)
    const lead = new Vector3().subVectors(points[6], points[4]).dot(forward) / width
    // The index and middle fingers form the contact surface. A trailing
    // pinky while closing should not drop the thumb through the index.
    const fold = Math.min(...fingers.slice(0, 2).map(f => smoothstep(f.bends[0], degToRad(25), degToRad(55)) *
      smoothstep(f.bends[1], degToRad(40), degToRad(70))))
    const outside = fold * smoothstep(lead, 0, .025) * smoothstep(-last.x, .08, .35) *
      smoothstep(first.z, .10, .28)
    if (outside > 0) {
      // Partially folded fingers project farther from the palm than a fist.
      const clearance = Math.min(.6, 1 - smoothstep(fingers[0].bends[0] + fingers[0].bends[1], degToRad(145), degToRad(196)))
      return wrapOutside(rotations, restPosition, last, outside, clearance)
    }
  }
  const weight = smoothstep(indexBend, degToRad(50), degToRad(80)) *
    (1 - smoothstep(gap, .44, .61)) * smoothstep(second.x, .06, .28) *
    smoothstep(second.y, .55, .83) * smoothstep(last.x, 0, .15) *
    (1 - smoothstep(Math.max(Math.abs(first.z), Math.abs(second.z)), .10, .30))
  if (!weight) return unchanged

  // Limit inward travel at each joint. A small forward offset keeps the
  // web clear. Always start at the original attachment (V2 bone units are mm).
  const turn = (v, stop, limit) => MathUtils.clamp(Math.atan2(v.x, v.y) - degToRad(stop), 0, degToRad(limit))
  const baseTurn = weight * turn(first, 27, 5)
  const nextBase = new Quaternion().setFromAxisAngle(normal, baseTurn).multiply(base)
  const extra = weight * turn(second.clone().applyAxisAngle(normal, baseTurn), 11.5, 10)
  if (!baseTurn && !extra) return unchanged
  const travel = weight * smoothstep(baseTurn + extra, 0, degToRad(5))
  const position = restPosition.clone().addScaledVector(new Vector3(-1.5, 0, 4), travel)

  // Express the palm's rotation axis in the knuckle's parent frame.
  // Keep the distal joint's local bend, including its outward correction.
  const axis = normal.clone().applyQuaternion(nextBase.clone().invert())
  const nextKnuckle = new Quaternion().setFromAxisAngle(axis, extra).multiply(knuckle)
  const placed = [nextBase, nextKnuckle, tip]
  // Only emphasize an observed outward bend beside four folded fingers.
  // A straight thumb, a spread hand and a thumb crossing the fist stay free.
  if (!fingers?.every(f => f.bends) || fingers.length !== 4) return { rotations: placed, position }
  const folded = Math.min(...fingers.map(({ bends }) =>
    smoothstep(bends[0], degToRad(40), degToRad(70)) *
    smoothstep(bends[1], degToRad(50), degToRad(80))))
  const heading = v => Math.atan2(v.x, v.y)
  const outward = heading(last) - heading(second)
  const amount = folded * travel * smoothstep(outward, degToRad(4), degToRad(13)) *
    (1 - smoothstep(Math.abs(last.z), .35, .65))
  if (!amount) return { rotations: placed, position }

  // V2's first two headings place the thumb knuckle beside the index.
  // Turn the tip independently toward a 55-degree visible bend. Rotating
  // around the palm normal retains the tracked depth of each segment.
  const goals = [25.7, 13.4, 13.4 + 55]
  // If the knuckle sinks behind the side of the index, bring the attachment
  // slightly forward. Segment lengths are in V2 millimeters.
  const depth = position.z + 42 * first.z + 31 * second.z
  position.z += amount * MathUtils.clamp(9.4 - depth, 0, 3)
  const parent = new Quaternion()
  const original = new Quaternion()
  const adjusted = placed.map((rotation, i) => {
    original.multiply(rotation)
    const start = heading(up.clone().applyQuaternion(original))
    const current = up.clone().applyQuaternion(rotation).applyQuaternion(parent)
    const localAxis = normal.clone().applyQuaternion(parent.clone().invert())
    const delta = heading(current) - MathUtils.lerp(start, degToRad(goals[i]), amount)
    const result = new Quaternion().setFromAxisAngle(localAxis, delta).multiply(rotation)
    parent.multiply(result)
    return result
  })
  return { rotations: adjusted, position }
}

// V2's curled index tip occupies the inside of the thumb pad. Slide the
// attachment slightly toward the wrist and outwards to clear it, then lift
// the first two links over the folded fingers. Directions use V2 palm axes.
function wrapOutside(rotations, restPosition, last, amount, clearance) {
  const position = restPosition.clone().addScaledVector(new Vector3(4, -4, -1), amount)
  const directions = [
    new Vector3(14, 30.6 - 12 * clearance, 25.4 + 10 * clearance),
    new Vector3(-14, 15 - 7 * clearance, 23.2 + 3 * clearance),
    new Vector3(-22, 7 + 5 * (last.y - .55), 1),
  ]
  // Rotate about each joint in its parent's frame, preserving bone lengths
  // and the tracked twist. Blend toward clearance only as evidence grows.
  const parent = new Quaternion()
  const wrapped = rotations.map((rotation, i) => {
    const target = directions[i].normalize().applyQuaternion(parent.clone().invert())
    const swing = new Quaternion().setFromUnitVectors(up.clone().applyQuaternion(rotation), target)
    const next = swing.multiply(rotation)
    parent.multiply(next)
    return rotation.clone().slerp(next, amount)
  })
  return { rotations: wrapped, position }
}

// V2 leaves about 2 mm between parallel fingers. Converge neighboring
// fingers by roughly 2 degrees over their length, keeping the mean heading.
// Inputs are ordered from index to pinky and bends are already calibrated.
export function alignExtendedFingers(fingers, points, reflection) {
  if (!points || fingers.length !== 4 || fingers.some(f => !f.reference || !f.bends)) return fingers
  const headings = fingers.map(({ reference: [x, y] }) => Math.atan2(x, y))
  const mean = headings.reduce((sum, angle) => sum + angle, 0) / 4
  const fade = (value, low, high) => 1 - MathUtils.smoothstep(value, low, high)
  const degrees = MathUtils.radToDeg
  let weight = fade(degrees(Math.max(...headings) - Math.min(...headings)), 6, 12)

  // A straight hand can still have noisy depth, especially at the tips.
  // Require all four fingers to look extended. Preserve deliberate bends
  // and use relative spacing so hand size and camera distance don't matter.
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
  for (const [i, { bends }] of fingers.entries()) {
    weight = Math.min(weight, fade(degrees(bends[0]), 18, 30),
      fade(degrees(bends[1]), 24, 38), fade(degrees(bends[2]), 38, 50))
    if (!weight) return fingers
    if (i === 3) break
    const base = 5 + 4 * i
    if (![base, base + 4, base + 3, base + 7].every(index => points[index])) return fingers
    const width = distance(points[base], points[base + 4])
    const spacing = distance(points[base + 3], points[base + 7]) / width
    if (width < 1e-6 || !Number.isFinite(spacing)) return fingers
    weight = Math.min(weight, fade(spacing, 1.12, 1.4))
  }

  // Leave a little natural flexion. Return fresh targets so the correction
  // never feeds back into tracking, neutral calibration or recognition.
  return fingers.map((finger, i) => {
    const inward = MathUtils.degToRad((i - 1.5) * 2 * reflection)
    const heading = MathUtils.lerp(headings[i], mean + inward, weight)
    return { ...finger, reference: [Math.sin(heading), Math.cos(heading), 0],
      bends: finger.bends.map(angle => angle * (1 - .9 * weight)) }
  })
}

// Coordinate folded fingers even when the tips still point toward the wrist.
// Only a tight fist needs the extra inward curl. Inputs and outputs are radians.
export function closeFist(fingers) {
  if (fingers.length !== 4 || fingers.some(f => !f.bends)) return fingers
  let weight = 1
  let folded = 1
  let minTip = Infinity, maxTip = -Infinity
  const ramp = (angle, start, end) => MathUtils.smoothstep(MathUtils.radToDeg(angle), start, end)
  for (const { bends: [base, middle, tip] } of fingers) {
    weight = Math.min(weight, ramp(base, 35, 52), ramp(middle, 45, 65), ramp(tip, 15, 40),
      ramp(base + middle + tip, 170, 205))
    // Require all four knuckles to fold together. A pointing finger or
    // a hook with straight base joints should keep its measured pose.
    folded = Math.min(folded, ramp(base, 35, 53), ramp(middle, 48, 70))
    minTip = Math.min(minTip, tip)
    maxTip = Math.max(maxTip, tip)
  }
  // One deliberately straight tip among tightly curled tips is a separate pose.
  const bases = fingers.map(f => f.bends[0])
  folded *= (1 - ramp(maxTip - minTip, 45, 65)) *
    (1 - ramp(Math.max(...bases) - Math.min(...bases), 25, 35))

  // In a relaxed A, a low middle-finger bend estimate can release the whole
  // group. Use the other three fingers as evidence when their bases and
  // middle joints are folded and at least two of their tips are relaxed.
  const neighbors = [fingers[0], fingers[2], fingers[3]]
  const neighborTips = neighbors.map(f => f.bends[2]).sort((a, b) => a - b)
  const together = Math.min(...neighbors.map(({ bends: [base, joint] }) =>
    Math.min(ramp(base, 35, 52), ramp(joint, 48, 70))))

  // Require a bend in both middle-finger joints so pointing and hooks
  // release naturally. Reuse the relaxed alignment without adding tip curl.
  const [base, joint, tip] = fingers[1].bends
  const support = together * (1 - ramp(neighborTips[1], 25, 50)) *
    (1 - ramp(tip, 30, 55)) * ramp(base, 16, 38) * ramp(joint, 24, 50) *
    ramp(base + joint, 70, 108)
  folded = Math.max(folded, support)
  if (!weight && !folded) return fingers

  // V2's longer fingers need a small turn toward the pinky to nest together.
  // Keep a little of the measured curl and leave clearance at the palm.
  const inward = [5, 3.8, 2.5, 0]
  // With the thumb extended the palm bulges under the index fingertip.
  // Stop that knuckle slightly earlier even when the thumb is out of view.
  const curl = [[88, 110, 81], [90, 110, 72], [90, 110, 72], [90, 110, 72]]
  // Compensate for V2's staggered knuckle heights. The shorter pinky starts
  // lower on the palm, so bend its base less. Keep the measured tip bend.
  const relaxed = [[86, 94], [90, 88], [86, 94], [78, 98]]
  const relaxedTurn = [3, 1, 1, 0]
  const alignment = folded * (1 - weight)
  const targets = fingers.map((finger, i) => ({
    ...finger,
    bends: finger.bends.map((bend, j) => {
      const tight = MathUtils.lerp(bend, MathUtils.degToRad(curl[i][j]), weight * .95)
      return j === 2 ? tight : tight + .95 * alignment * (MathUtils.degToRad(relaxed[i][j]) - bend)
    }),
    fistTurn: MathUtils.degToRad(inward[i] * weight + relaxedTurn[i] * alignment),
  }))

  // With straight tips, level the middle PIP (second knuckle) against its
  // neighbors. Fade out before the tight fist takes over or the finger lifts.
  const level = alignment * (1 - ramp(tip, 10, 35)) * (1 - ramp(neighborTips[1], 15, 40))
  if (level) levelMiddleKnuckle(targets, level)
  return targets
}

// Estimate height along the palm by projecting V2's first finger segments
// onto the wrist-to-fingers axis. The middle base starts 4.5 mm above the
// average index/ring base. Ignore the small sideways spread in this folded pose.
function levelMiddleKnuckle(targets, level) {
  const [index, middle, ring] = targets
  const bends = middle.bends
  const neighborHeight = (43 * Math.cos(index.bends[0]) + 44 * Math.cos(ring.bends[0])) / 2
  const target = Math.acos((neighborHeight - 4.5) / 47)
  // Transfer a bounded angle between the two joints. This lowers the knuckle
  // while preserving the direction of the last two segments and their bend.
  const shift = level * MathUtils.clamp(target - bends[0], 0, MathUtils.degToRad(7))
  bends[0] += shift
  bends[1] -= shift
}

// Match the measured fan in the palm plane, subtracting the fan already built
// into the rest pose. Near a closed fist the projection becomes unreliable.
export function fingerBaseTarget(rest, reference, reflection, bend, fistTurn = 0) {
  const authored = up.clone().applyQuaternion(rest)
  const fan = Math.atan2(-authored.x, authored.y)
  const measured = reference ? Math.atan2(-reflection * reference[0], reference[1]) : fan
  const confidence = 1 - MathUtils.smoothstep(bend, Math.PI / 3, Math.PI / 2)
  const spread = MathUtils.clamp(measured - fan, -Math.PI / 6, Math.PI / 6) * confidence
  const target = new Quaternion().setFromAxisAngle(normal, spread).multiply(rest)
    .multiply(new Quaternion().setFromAxisAngle(across, bend))
  // Turn around the bent finger's local axis. The V2 wrapper already mirrors
  // this rotation for the other hand, so the sign is the same on both sides.
  if (fistTurn) target.multiply(new Quaternion().setFromAxisAngle(normal, fistTurn))
  return target
}

// Anchor rotation at landmark 0. Clamp the rotated bounding box rather than
// the wrist itself so both the fingers and short forearm stay in the room.
export function wristPosition(wrist, viewport, extent, centerOffset, anchor) {
  if (!Number.isFinite(wrist?.x) || !Number.isFinite(wrist?.y)) return null
  const limitX = Math.max(0, viewport.width / 2 - extent.x - .15)
  const limitY = Math.max(0, viewport.height / 2 - extent.y - .15)
  // Recenter the recorded wrist around its first sample. Use identical
  // coordinates for every seek, with room above the playback controls.
  const x = ((anchor?.x ?? .5) - wrist.x) * viewport.width * .65
  const y = ((anchor?.y ?? .5) - wrist.y) * viewport.height * .35
  const dx = anchor ? 0 : centerOffset.x
  const dy = anchor ? .32 : centerOffset.y
  return new Vector3(
    MathUtils.clamp(x + dx, -limitX, limitX) - centerOffset.x,
    2.35 + MathUtils.clamp(y + dy, -limitY, limitY) - centerOffset.y, 0)
}
