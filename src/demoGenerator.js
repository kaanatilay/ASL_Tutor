import { MathUtils } from 'three'
import { demoVersion } from './demoFeatures.js'

export const generatorVersion = 'v2-static-motion-v1'
const { clamp } = MathUtils
const digits = ['index', 'middle', 'ring', 'pinky']
const vector = (a, size) => Array.isArray(a) && a.length === size && a.every(Number.isFinite)

// Reject incompatible recordings before constructing rotations. This version
// understands one static hand. Never quietly drop a second hand or key pose.
function readTarget(data) {
  const pose = data?.keyPoses?.[0]
  const hand = pose?.hands?.[0]
  if (data?.schemaVersion !== 1 || data.version !== demoVersion ||
      data.keyPoses?.length !== 1 || pose?.hands?.length !== 1 ||
      !data.sourceRevision || !data.recordingId || !Number.isFinite(pose.timestampMs) ||
      !['Left', 'Right'].includes(hand?.side) || !vector(hand.normalizedJoints, 63) ||
      !Number.isFinite(hand.palm?.yawRad) || !vector(hand.thumb?.gaps, 4) ||
      !Array.isArray(hand.thumb.directions) || hand.thumb.directions.length !== 3 ||
      !hand.thumb.directions.every(v => vector(v, 3) && Math.hypot(...v) > 0) ||
      hand.fingers?.length !== 4 || !digits.every((name, i) => {
        const f = hand.fingers[i]
        return f?.name === name && vector(f.bendDeg, 3) && Number.isFinite(f.fanDeg) &&
          ['extended', 'folded', 'curved'].includes(f.state)
      }) || !Array.isArray(hand.approach?.halfwayMs) || hand.approach.halfwayMs.length !== 5 ||
      !hand.approach.halfwayMs.every(t => t === null || Number.isFinite(t))) {
    throw new Error('Expected one valid static demo target. Check or refresh demo-features.json.')
  }
  return hand
}

// Infer relationships in palm space. The recording label is metadata only.
// A nearby fingertip is an estimate of placement, never proof of depth.
function relationships({ fingers, thumb, normalizedJoints: p }) {
  const states = fingers.map(f => f.state)
  const folded = states.filter(s => s === 'folded').length
  const straight = fingers.every(({ bendDeg: [base, middle] }) => base < 25 && middle < 35)
  const fold = folded === 4 && fingers.every(({ bendDeg: [base, middle] }) => base > 40 && middle > 55)
  // A single-index pose cannot safely replace a crossed pair or a raised pinky.
  const indexOnly = states[0] === 'extended' && !states.slice(1).includes('extended')
  const tip = fingers.reduce((sum, f) => sum + f.bendDeg[2], 0) / 4
  const closed = fold && tip > 67
  const together = straight && Math.abs(p[60] - p[24]) < .9
  const nearest = thumb.gaps.indexOf(Math.min(...thumb.gaps))
  const dirs = thumb.directions
  let mode = 'measured'
  if (fold && p[12] < p[15] - .2 && dirs[1][1] > .7) mode = 'alongside'
  else if (straight && dirs[2][0] < -.65) mode = 'diagonal'
  else if (closed && p[12] < 0 && dirs[2][0] < -.55) mode = 'outside'
  else if (states.every(s => s === 'curved') && thumb.gaps[0] > 1 && dirs[2][0] > 0) mode = 'openCurve'
  else if (indexOnly && thumb.gaps[nearest] < .35 && [1, 2].includes(nearest)) mode = 'contact'
  else if (indexOnly && folded === 3 && dirs[2][0] > 0) mode = 'spread'
  else if (folded === 4 && [1, 2].includes(nearest) && dirs[2][0] < 0) mode = 'under'
  return { mode, states, nearest: digits[nearest], covering: mode === 'under' ? nearest + 1 : 0,
    together, fold, closed, tip }
}

// Joint rows follow gestureDefinitions.js. Reduce tracking noise for grouped
// digits while retaining individual bend measurements for other shapes.
function coordinatedFingers(hand, pose) {
  const { together, fold, closed, tip } = pose
  return hand.fingers.map(({ bendDeg: [b, m, t], fanDeg }, i) => {
    if (together) return [b * .1, m * .08, t * .06, 0, (1.5 - i) * 1.8]
    if (!fold) return [b, m, t, 0, fanDeg]
    // Compensate for the longer central digits on this particular V2 rig.
    const length = [0, 1, .6, -1][i]
    return [
      88 + length * (closed ? 1 : 4) + clamp((b - 70) * .1, -2, 2),
      (closed ? 108 : 115) - length * 4 + (i === 2 ? 4 : 0) + (m - 85) * .1,
      closed ? clamp(tip + (t - tip) * .2, 68, 82) : clamp((t - 40) * .65, 10, 23),
      (3 - i) * (closed ? 1.5 : 1),
    ]
  })
}

// Splay and lower the fingers beyond the exit. Preserve the earlier tucked
// path until the last fraction of the approach, then reveal the distal tip.
export function tuckedPose(count) {
  // A single covering finger needs a shorter lateral reach and extra
  // separation between the three lowered digits.
  if (count === 1) return {
    fingers: [[74, 92, 22, -8], [104, 85, 47, 6], [104, 85, 47, 12], [104, 85, 47, 18]],
    thumb: [[.88, .85, .44], [-.73, .54, .23], [-.53, .72, .36]],
    exit: {
      approach: [[1, .85, .44], [-.73, .54, .23], [-.53, .72, .36]],
      speed: 1.32, start: 47 / 30, amount: .8,
    },
  }
  if (count !== 2 && count !== 3) throw new Error('Choose a gap between adjacent fingers.')
  const wide = count === 3
  const fingers = digits.map((_, i) => i < count
    ? [i < count - 1 ? 77 : 74, 92, 22, -8]
    : [104, 85, 47, i === 3 ? (wide ? 6 : 15) : 9])
  return {
    fingers,
    thumb: [[wide ? -.26 : .20, .91, .40], [-.86, wide ? .52 : .575, .17], [-.63, .76, .39]],
    exit: {
      approach: [[wide ? -.16 : .33, .91, .40], [-.86, .47, .2], [-.65, .68, .39]],
      speed: 1.32, start: (wide ? 44 : 47) / 30, amount: wide ? .76 : .8,
    },
  }
}

// Calibrated V2 poses for recognized combinations. Thumb vectors are in
// palm space, root offsets in millimetres and presentation yaw in radians.
function targetPose(hand, pose) {
  const thumb = hand.thumb.directions
  const yaw = hand.palm.yawRad
  const fingers = pose.mode === 'measured'
    ? hand.fingers.map(f => [...f.bendDeg, 0, f.fanDeg])
    : coordinatedFingers(hand, pose)
  const up = [2, 2, 1, 0, -3]
  switch (pose.mode) {
    case 'alongside': {
      const angle = MathUtils.radToDeg(Math.atan2(thumb[2][0], thumb[2][1]))
      const directions = [26, 14, clamp(angle * 2 + 25, 55, 70)].map(deg =>
        [Math.sin(MathUtils.degToRad(deg)), Math.cos(MathUtils.degToRad(deg)), 0])
      return { fingers, thumb: directions, offset: [-1, 0, 4] }
    }
    case 'diagonal': {
      const rise = clamp(.4 + thumb[2][1] * .3, .3, .55)
      return { fingers, thumb: [[thumb[0][0], .8, .6], [-.9, rise, -.18], [-.9, rise, -.18]], offset: [-1, -4, 0] }
    }
    case 'outside':
      return { fingers, thumb: [[.34, .74, .62], [-.48, .5, .73], [-.94, thumb[2][1] * .6, .05]], offset: [4, -4, 1] }
    case 'openCurve':
      return { fingers: digits.map((_, i) => [52, 45, 22, 0, (1.5 - i) * 2]),
        thumb: [[.8, .3, .56], [.22, .08, .97], [-.08, .24, .97]], yawRad: yaw }
    case 'contact':
      return { fingers: [up, [53, 77, 30, 0, 0], [55, 79, 32, 0, -1], [58, 80, 36, 0, -4]],
        thumb: [[.28, .72, .63], [-.29, .76, .345], [-.83, .51, .24]], yawRad: yaw * .45 }
    case 'spread':
      return { fingers: [up, [90, 105, 75, 2], [89, 109, 74, 1], [87, 108, 74, 0]],
        thumb: [[.91, .39, .12], [1, .06, .05], [1, .01, 0]], yawRad: yaw * .32 }
    case 'under':
      return { ...tuckedPose(pose.covering), yawRad: yaw * .5 }
    default:
      return { fingers, thumb: thumb.map(v => [...v]), yawRad: yaw }
  }
}

// Use observed ordering with bounded delays. Missing crossings stay neutral
// instead of treating the target timestamp as a measured movement time.
export function motion(mode, [thumb, ...times]) {
  const usable = times.filter(t => t !== null)
  const mean = usable.length ? usable.reduce((sum, t) => sum + t, 0) / usable.length : 0
  const shift = (t, bound) => t === null || !usable.length ? 0 : clamp((t - mean) / 1000, -bound, bound)
  const outside = mode === 'outside'
  const under = mode === 'under'
  const fingerTiming = { start: under ? .93 : .5, end: under ? 1.7 : 1.32, delay: 0,
    fingerDelays: times.map(t => shift(t, .05)), jointDelay: outside ? [.38, .36, .28] : [0, -.03, .04] }
  const thumbStart = under ? .36 : (outside ? 1.04 : mode === 'alongside' ? .65 : .95) + shift(thumb, .08)
  const timing = { fingerTiming, thumbStart }
  if (outside) {
    timing.liftStart = .48
    timing.lift = [[.57, .58, .58], [.08, .66, .75], [-.55, .7, .46]]
    timing.clearance = { radians: .32, rise: [1, 1.34], fall: [1.5, 1.8] }
  }
  if (mode === 'diagonal') timing.sweep = [[.48, .6, .64], [-.25, .52, .82], [-.32, .5, .8]]
  return timing
}

// Produce a serializable draft without writing files, modifying the input,
// changing the Tutor library or approving the generated movements.
export function generateDemo(data) {
  const hand = readTarget(data)
  const pose = relationships(hand)
  const review = []
  if (pose.mode === 'measured') review.push('Check uncalibrated finger and thumb placement.')
  if (pose.mode === 'under') review.push('Check the thumb exit and which fingers cover it.')
  if (pose.mode === 'contact') review.push('Confirm contact with the middle fingertip.')
  if (hand.thumb.nearestVotes < data.keyPoses[0].sampleCount) review.push('Closest fingertip varies across frames.')
  if (hand.approach.halfwayMs.includes(null)) review.push('Some movement timing was estimated.')
  return {
    schemaVersion: 1, generatorVersion,
    source: { recordingId: data.recordingId, letter: data.letter, revision: data.sourceRevision, version: data.version },
    relationships: pose, review,
    animation: { offset: [0, 0, 0], yawRad: 0, ...targetPose(hand, pose), ...motion(pose.mode, hand.approach.halfwayMs) },
  }
}
