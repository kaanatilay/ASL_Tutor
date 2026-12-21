import { motion, tuckedPose } from './demoGenerator.js'

// Each preset supplies V2 bend, turn and optional fan angles in degrees.
// These are isolated digit targets. They do not change the thumb path or
// attempt to infer a different gesture from the user's edits.
function fingerTarget(state, index) {
  const fan = (1.5 - index) * 1.8
  switch (state) {
    case 'extended': return [1, 1, 1, 0, fan]
    case 'curved': return [52, 45, 22, 0, fan]
    case 'folded': return [[88, 109, 81, 5], [89, 109, 73, 3.8], [89, 108, 72, 2.5], [89, 108, 72, 0]][index]
    default: throw new Error('Unknown finger adjustment.')
  }
}

// V2 fingertip targets pair a thumb direction with a bend for the selected
// finger. Both digits share the reach. Other fingers retain their draft rows.
const contacts = {
  index: { row: [53, 64, 30, 0, 0], thumb: [[.55, .72, .63], [-.1, .76, .345], [-.49, .51, .24]] },
  middle: { row: [53, 77, 30, 0, 0], thumb: [[.28, .72, .63], [-.29, .76, .345], [-.83, .51, .24]] },
  ring: { row: [55, 78, 32, 0, -1], thumb: [[.10, .75, .57], [-.6, .69, .36], [-.85, .42, .25]] },
  pinky: { row: [58, 68, 36, 0, -4], thumb: [[-.10, .75, .52], [-.82, .53, .3], [-.89, .35, .20]] },
}

// Neutral V2 targets for explicit placement overrides. Auto always uses the
// original recording-specific directions, timing and attachment offset.
const placements = {
  alongside: { thumb: [[.44, .9, 0], [.24, .97, 0], [.93, .37, 0]], offset: [-1, 0, 4] },
  diagonal: { thumb: [[.14, .8, .58], [-.91, .43, -.16], [-.91, .43, -.21]], offset: [-1, -4, 0] },
  outside: { thumb: [[.34, .74, .62], [-.48, .5, .73], [-.94, .32, .05]], offset: [4, -4, 1] },
  spread: { thumb: [[.91, .39, .12], [1, .06, .05], [1, .01, 0]] },
  openCurve: { thumb: [[.8, .3, .56], [.22, .08, .97], [-.08, .24, .97]] },
}

// Rebuild the path when placement changes so a previous sweep or lift cannot
// leak into a new pose. Retain the reference's per-finger movement order.
function adjustThumb(animation, { mode, covering, contact, exposure }) {
  let target = animation
  if (mode) {
    const timing = motion(mode, [null, null, null, null, null])
    timing.fingerTiming.fingerDelays = animation.fingerTiming.fingerDelays
    target = { yawRad: animation.yawRad, fingers: animation.fingers.slice(), offset: [0, 0, 0], ...timing }
    if (mode === 'under') {
      Object.assign(target, tuckedPose(covering))
    } else if (mode === 'contact') {
      const i = Object.keys(contacts).indexOf(contact)
      if (i < 0) throw new Error('Choose a fingertip for contact.')
      target.fingers[i] = contacts[contact].row
      target.thumb = contacts[contact].thumb
    } else {
      if (!Object.hasOwn(placements, mode)) throw new Error('Unknown thumb placement.')
      Object.assign(target, placements[mode])
    }
  }
  if (exposure == null) return target
  if (!target.exit || !Number.isFinite(exposure) || exposure < 0 || exposure > 1) {
    throw new Error('Tip exposure requires a thumb exit and a value from 0 to 1.')
  }
  return { ...target, exit: { ...target.exit, amount: exposure } }
}

// Spacing and closure are signed percentages relative to the current draft.
// A contact pair stays anchored unless its finger was explicitly overridden.
function shapeFinger(row, index, spacing, closure, target) {
  const [base, middle, tip, turn, fan] = row
  const extended = base < 20 && middle < 30
  const folded = base >= 68 && middle >= 75
  let b = base, m = middle, t = tip
  if (!extended && closure) {
    if (target.exit) {
      // Keep the channel open for an emerging thumb.
      t += closure * (closure < 0 ? 20 : 10)
    } else if (!folded) {
      b += closure * 15
      m += closure * 28
      t += closure * 18
    } else if (closure < 0) {
      // In an outside fist, open the tips first so they stay under the thumb.
      b *= 1 + closure * (target.clearance ? 0 : .15)
      m += closure * (target.clearance ? 7 : middle * .19)
      t += closure * (target.clearance ? 42 : tip * .32)
    } else if (tip < 50) {
      // Give relaxed fingertips room to curl without driving into the palm.
      b -= 2 * closure
      m -= 5 * closure
      t += 36 * closure
    } else {
      t += 6 * closure
    }
  }
  const bends = [Math.max(0, b), Math.max(0, m), Math.max(0, t)]
  if (!spacing) return [...bends, ...row.slice(3)]

  // The rig suppresses sideways fan at high flexion. Use a small knuckle
  // turn there instead. The outer digits travel farther than the inner pair.
  const side = 1.5 - index
  if (base >= 68) {
    // The ring finger borders the exit in a three-finger tuck. Moving it
    // farther outward closes the channel against the exposed thumb tip.
    if (target.exit && index === 2 && spacing > 0) return [...bends, ...row.slice(3)]
    const amount = spacing < 0 ? .3 : 4
    return [...bends, turn - side * amount * spacing, ...row.slice(4)]
  }
  const start = fan ?? 0
  const limit = side * (spacing > 0 ? -10 : extended ? 2 : 3)
  const end = (spacing * side > 0 ? Math.min : Math.max)(start, limit)
  return [...bends, turn, start + (end - start) * Math.abs(spacing)]
}

// Always start from the original draft. Missing overrides restore the exact
// generated rows, including contact corrections and individual timing.
export function baseAnimation(animation, { fingers = [], yawDeg = null, thumb, spacing = 0, closure = 0 }, relationships = {}) {
  const target = thumb ? adjustThumb(animation, thumb) : animation
  if (![spacing, closure].every(v => Number.isFinite(v) && Math.abs(v) <= 100)) {
    throw new Error('Finger adjustments must be between -100 and 100.')
  }
  if (yawDeg === null && !fingers.some(Boolean) && !spacing && !closure) return target
  if (yawDeg !== null && (!Number.isFinite(yawDeg) || Math.abs(yawDeg) > 180)) {
    throw new Error('Choose a palm rotation between -180 and 180 degrees.')
  }
  const contact = thumb?.mode ? thumb.contact : relationships.mode === 'contact' ? 'middle' : null
  const anchor = Object.keys(contacts).indexOf(contact)
  const rows = target.fingers.map((row, i) => {
    if (i === anchor && !fingers[i]) return row
    const preset = fingers[i] ? fingerTarget(fingers[i], i) : row
    return shapeFinger(preset, i, spacing / 100, closure / 100, target)
  })
  // Leave a little clearance above a loosening or widening outside fist.
  const relax = Math.max(0, -closure / 100)
  const spread = Math.max(0, spacing / 100)
  const lift = target.clearance ? 3 * relax + spread * (1 + 1.8 * relax) : 0
  return {
    ...target,
    fingers: rows,
    offset: lift ? [target.offset[0], target.offset[1], target.offset[2] + lift] : target.offset,
    ...(target.clearance && relax ? { clearance: { ...target.clearance, radians: target.clearance.radians + .09 * relax } } : {}),
    yawRad: yawDeg === null ? animation.yawRad : yawDeg * Math.PI / 180,
  }
}

// The order here matches V2's finger rows. Limits apply to manual edits
// only, so loading an older measured pose never silently changes it.
export const jointControls = [
  ['base', 'Base bend', 0, 110],
  ['middle', 'Middle bend', 0, 125],
  ['tip', 'Tip bend', 0, 90],
  ['turn', 'Knuckle turn', -25, 25],
  ['fan', 'Sideways spread', -30, 30],
]
const clamp = (value, low, high) => Math.min(high, Math.max(low, value))
// Missing fan uses the V2 bind direction. The rig clamps spread to
// 30 degrees either side of that direction, even for noisy measurements.
const restingFan = [-5, 0, 4, 10]
// Measured bends can start beyond the manual range. Allow a full
// half-turn correction back to zero while still bounding the final angle.
const limits = { base: 180, middle: 180, tip: 180, turn: 50, fan: 60 }

// Validate the optional per-finger offsets on the server as well as in the
// player. Sparse arrays become null entries when sent through JSON.
export function validPrecision(items) {
  return Array.isArray(items) && items.length <= 4 && items.every(item =>
    item === null || (item && typeof item === 'object' && !Array.isArray(item) &&
      Object.entries(item).every(([key, value]) => Number.isFinite(value) &&
        (key === 'curl' || key === 'side' ? Math.abs(value) <= 100 :
          Object.hasOwn(limits, key) && Math.abs(value) <= limits[key]))))
}

// Blend through the exact starting pose instead of jumping to a generic
// curve on first movement. Each finger has its own calibrated fist target.
export function fingerControls(row, index, offsets = {}) {
  const closed = fingerTarget('folded', index)
  const total = values => values[0] + values[1] + values[2]
  // Leave enough slider travel on both sides for the joint furthest
  // from its endpoint, especially on near-fists with a relaxed tip.
  const bends = row.slice(0, 3)
  const openSteps = Math.ceil(Math.max(...bends) / 2)
  const closeSteps = Math.ceil(Math.max(...bends.map((v, i) => Math.abs(closed[i] - v))) / 2)
  const start = openSteps + closeSteps > 100
    ? Math.round(100 * openSteps / (openSteps + closeSteps))
    : clamp(Math.round(100 * total(row) / total(closed)), openSteps, 100 - closeSteps)
  const curl = clamp(start + (offsets.curl ?? 0), 0, 100)
  const side = offsets.side ?? 0
  const main = row.slice()
  for (let i = 0; i < 3; i++) {
    if (curl < start) main[i] = row[i] * curl / start
    if (curl > start) main[i] = row[i] + (closed[i] - row[i]) * (curl - start) / (100 - start)
  }

  // Fine offsets are always relative to the main controls, never the last
  // rendered row. Saturation at a limit does not erase the saved offset.
  const angles = main.slice()
  const rest = restingFan[index]
  const fan = clamp(row[4] ?? rest, rest - 30, rest + 30)
  main[4] = fan
  function apply(i) {
    const [key, , low, high] = jointControls[i]
    if (!offsets[key]) return
    const center = key === 'fan' ? rest : 0
    angles[i] = clamp(main[i] + offsets[key], low + center, high + center)
  }
  for (let i = 0; i < 3; i++) apply(i)

  // V2 fades fan between 60 and 90 degrees. Hand off to a smaller
  // knuckle turn as the base bends. Preserve omitted fan at neutral.
  if (side) {
    const bent = clamp((main[0] - 60) / 30, 0, 1)
    const turn = bent * bent * (3 - 2 * bent)
    main[3] = clamp(row[3] + side * .09 * turn, -25, 25)
    main[4] = clamp(fan + side * .20, rest - 30, rest + 30)
    angles[3] = main[3]
    angles[4] = main[4]
  }
  apply(3)
  apply(4)
  return { start, curl, side, main, angles, rest }
}

// Apply individual refinements last, including deliberate changes to an
// otherwise anchored contact finger. No precision edits means legacy output.
export function adjustAnimation(animation, edits, relationships) {
  const base = baseAnimation(animation, edits, relationships)
  if (edits.precision === undefined) return base
  if (!validPrecision(edits.precision)) throw new Error('Invalid finger adjustments.')
  if (!edits.precision.some(Boolean)) return base
  return { ...base, fingers: base.fingers.map((row, i) => edits.precision[i]
    ? fingerControls(row, i, edits.precision[i]).angles : row) }
}
