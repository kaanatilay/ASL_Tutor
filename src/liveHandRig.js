import { MathUtils, Quaternion, Vector3 } from 'three'

const up = new Vector3(0, 1, 0)
const across = new Vector3(1, 0, 0)
const normal = new Vector3(0, 0, 1)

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

// Match the measured fan in the palm plane, subtracting the fan already built
// into the rest pose. Near a closed fist the projection becomes unreliable.
export function fingerBaseTarget(rest, reference, reflection, bend) {
  const authored = up.clone().applyQuaternion(rest)
  const fan = Math.atan2(-authored.x, authored.y)
  const measured = reference ? Math.atan2(-reflection * reference[0], reference[1]) : fan
  const confidence = 1 - MathUtils.smoothstep(bend, Math.PI / 3, Math.PI / 2)
  const spread = MathUtils.clamp(measured - fan, -Math.PI / 6, Math.PI / 6) * confidence
  return new Quaternion().setFromAxisAngle(normal, spread).multiply(rest)
    .multiply(new Quaternion().setFromAxisAngle(across, bend))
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
