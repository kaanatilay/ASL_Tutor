import { gestures } from './gestureDefinitions.js'
import { MathUtils, Quaternion, Vector3 } from 'three'
import { fingerBaseTarget } from './liveHandRig.js'

export const duration = 5
export const targetTime = 1.8
const { degToRad, smoothstep } = MathUtils
const up = new Vector3(0, 1, 0)
const hinge = new Vector3(1, 0, 0)

export const hasAnimation = letter => Object.hasOwn(gestures, letter)

// Convert directions to local rotations once, keeping the rig's original
// bone roll. Each child inherits the completed rotation of its parent.
function thumbPose(joints, directions) {
  const parent = new Quaternion()
  return joints.map(({ rest }, i) => {
    const desired = new Vector3(...directions[i]).normalize().applyQuaternion(parent.clone().invert())
    const rotation = new Quaternion().setFromUnitVectors(up.clone().applyQuaternion(rest), desired).multiply(rest)
    parent.multiply(rotation)
    return rotation
  })
}

// Built-in fallback for letters without a locally approved animation.
export function createGesture(letter, fingers, thumb, origin) {
  return createGesturePlayer(gestures[letter], fingers, thumb, origin)
}

// Compile a standalone definition for one loaded rig. Absolute sampling keeps
// generated drafts independent of playback order and of the authored library.
export function createGesturePlayer(gesture, fingers, thumb, origin = thumb[0].bone.position.clone()) {
  const timing = gesture.fingerTiming
  const offset = new Vector3(...gesture.offset)
  const start = thumbPose(thumb, [[.79, .58, .2], [.66, .74, .1], [.56, .82, .12]])
  // Planar poses can specify headings in degrees instead of 3D vectors.
  const directions = gesture.thumb ?? gesture.thumbAngles.map(angle =>
    [Math.sin(degToRad(angle)), Math.cos(degToRad(angle)), 0])
  const end = thumbPose(thumb, directions)
  const lift = gesture.lift && thumbPose(thumb, gesture.lift)
  const sweep = gesture.sweep && thumbPose(thumb, gesture.sweep)
  const exit = gesture.exit && thumbPose(thumb, gesture.exit.approach)
  const clearance = new Quaternion()
  const localAxis = new Vector3()
  const guide = new Quaternion()
  const tracks = ['Index', 'Middle', 'Ring', 'Pinky'].map((name, i) => {
    const [base, middle, tip, turn, fan] = gesture.fingers[i].map(degToRad)
    const reference = fan === undefined ? null : [Math.sin(fan), Math.cos(fan), 0]
    return fingers[name].map(({ bone, rest }, j) => ({
      bone,
      open: rest.clone().multiply(new Quaternion().setFromAxisAngle(hinge, degToRad([6, 10, 5][j]))),
      closed: j === 0 ? fingerBaseTarget(rest, reference, -1, base, turn)
        : rest.clone().multiply(new Quaternion().setFromAxisAngle(hinge, j === 1 ? middle : tip)),
    }))
  })
  return seconds => {
    // Reverse the same path after the hold, releasing the thumb first.
    const t = seconds <= 3.8 ? Math.min(seconds, targetTime) : targetTime - (seconds - 3.8) * 1.5
    tracks.forEach((track, i) => {
      const progress = smoothstep(t, .5 + i * .025, 1.24 + i * .02)
      track.forEach(({ bone, open, closed }, j) => {
        // Optional per-joint delays let the knuckles and tips settle separately.
        const stagger = timing ? timing.jointDelay[j] + i * timing.delay : 0
        const fingerTime = t - (timing?.fingerDelays?.[i] ?? 0)
        const bend = timing ? smoothstep(fingerTime, timing.start + stagger, timing.end + stagger) : progress
        bone.quaternion.slerpQuaternions(open, closed, bend)
      })
    })
    // A tucked thumb enters early, then moves farther into its exit gap
    // only after the covering fingers have cleared its path.
    const thumbTime = exit ? Math.min(targetTime, t * gesture.exit.speed) : t
    const finish = smoothstep(thumbTime, gesture.thumbStart, targetTime)
    thumb[0].bone.position.copy(origin).addScaledVector(offset, finish)
    thumb.forEach(({ bone }, i) => {
      bone.quaternion.copy(start[i])
      if (lift) bone.quaternion.slerp(lift[i], smoothstep(t, gesture.liftStart, gesture.thumbStart))
      if (sweep) {
        guide.slerpQuaternions(sweep[i], end[i], finish)
        bone.quaternion.slerp(sweep[i], finish).slerp(guide, finish)
        return
      }
      bone.quaternion.slerp(end[i], finish)
      if (exit) {
        const exposure = gesture.exit.amount * smoothstep(t, gesture.exit.start, targetTime)
        guide.slerpQuaternions(start[i], exit[i], finish)
        bone.quaternion.slerp(guide, 1 - exposure)
      }
    })
    // Lift the second thumb segment around the palm's horizontal axis while
    // crossing a fist. Convert that axis into the rotated parent's space.
    if (gesture.clearance) {
      const { radians, rise, fall } = gesture.clearance
      const angle = radians * smoothstep(t, ...rise) * (1 - smoothstep(t, ...fall))
      localAxis.copy(hinge).applyQuaternion(guide.copy(thumb[0].bone.quaternion).invert())
      thumb[1].bone.quaternion.premultiply(clearance.setFromAxisAngle(localAxis, angle))
    }
  }
}
