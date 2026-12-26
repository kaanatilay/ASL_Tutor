import { normalizeHand } from './normalization.js'

// Experimental readiness gates from the six-clip study, independent of scoring.
export const calibrationLimits = Object.freeze({
  holdMs: 400, maxGapMs: 100, facing: .85, extension: .87,
  maxSpread: .10, maxDrift: .25,
})

const palm = [0, 5, 9, 13, 17]
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

// RMS of all ten palm distances in image units. Depth uses the image width
// as its scale, so this estimate is specific to the source resolution.
export function palmSize(landmarks, width, height) {
  const points = palm.map(i => landmarks?.[i])
  if (points.some(p => !p || ![p.x, p.y, p.z].every(Number.isFinite))) return null
  let sum = 0
  for (const [i, a] of points.entries()) {
    for (const b of points.slice(i + 1)) {
      sum += ((a.x - b.x) * width) ** 2 + ((a.y - b.y) * height) ** 2 + ((a.z - b.z) * width) ** 2
    }
  }
  const size = Math.sqrt(sum / 10)
  return size > 0 && Number.isFinite(size) ? size : null
}

// Use the four long fingers only, leaving the thumb relaxed. The ratio
// approaches one as the straight-line reach approaches the full joint chain.
function inspect(hands, width, height, side) {
  if (!hands?.length) return { reason: 'no-hand' }
  if (hands.length !== 1) return { reason: 'multiple-hands' }
  const [hand] = hands
  const pose = normalizeHand(hand)
  if (!pose.valid) return { reason: pose.reason }
  if (pose.warnings.length) return { reason: pose.warnings[0] }
  if (pose.handedness[0].categoryName !== side) return { reason: 'unexpected-hand' }
  const facing = pose.palmOrientation.zAxis.z * (side === 'Right' ? 1 : -1)
  if (facing < calibrationLimits.facing) return { reason: 'face-camera' }
  const p = hand.worldLandmarks
  for (const i of palm.slice(1)) {
    const chain = distance(p[i], p[i + 1]) + distance(p[i + 1], p[i + 2]) + distance(p[i + 2], p[i + 3])
    if (!chain || distance(p[i], p[i + 3]) / chain < calibrationLimits.extension) {
      return { reason: 'extend-fingers' }
    }
  }
  const size = palmSize(hand.landmarks, width, height)
  if (!size) return { reason: 'invalid-palm-size' }
  return { size, x: hand.landmarks[0].x * width, y: hand.landmarks[0].y * height }
}

// Use identical median and relative spread definitions for both methods.
// Interpolate percentiles even for short windows at lower camera rates.
export function summarizePalmSizes(values) {
  const sizes = values.slice().sort((a, b) => a - b)
  if (!sizes.length || sizes.some(size => !Number.isFinite(size) || size <= 0)) return null
  function percentile(q) {
    const i = (sizes.length - 1) * q
    return sizes[Math.floor(i)] * (1 - i % 1) + sizes[Math.ceil(i)] * (i % 1)
  }
  const scale = percentile(.5)
  const spread = (percentile(.9) - percentile(.1)) / scale
  return { scale, spread }
}

// During calibration also require a steady wrist relative to palm size.
function stability(samples) {
  const { scale, spread } = summarizePalmSizes(samples.map(s => s.size))
  const range = values => Math.max(...values) - Math.min(...values)
  const drift = Math.hypot(range(samples.map(s => s.x)), range(samples.map(s => s.y))) / scale
  return { scale, spread, drift }
}

// Create one detector per attempt. Feed ordered capture timestamps in ms,
// including empty detections. Retain only measurements for the current hold.
export function createOpenHandCalibration({ width, height, side = 'Right' }) {
  if (![width, height].every(n => Number.isFinite(n) && n > 0) || !['Right', 'Left'].includes(side)) {
    throw new Error('Calibration requires video dimensions and a valid hand side.')
  }
  const samples = []
  let previous = -Infinity
  let baseline
  function push({ timestampMs, hands }) {
    if (baseline) return baseline
    if (!Number.isFinite(timestampMs) || timestampMs < 0 || timestampMs <= previous) {
      throw new Error('Calibration timestamps must be nonnegative and strictly increasing.')
    }
    const gap = samples.length > 0 && timestampMs - previous > calibrationLimits.maxGapMs
    previous = timestampMs
    const sample = inspect(hands, width, height, side)
    if (gap || sample.reason) samples.length = 0
    if (sample.reason) return { ready: false, reason: sample.reason, heldMs: 0 }
    samples.push({ timestampMs, ...sample })

    // Slide past an unstable start without discarding a later, steady hold.
    let reason = gap ? 'tracking-gap' : 'hold-open'
    while (timestampMs - samples[0].timestampMs >= calibrationLimits.holdMs) {
      const stats = stability(samples)
      if (stats.spread > calibrationLimits.maxSpread) reason = 'unstable-size'
      else if (stats.drift > calibrationLimits.maxDrift) reason = 'wrist-moving'
      else {
        baseline = Object.freeze({ ready: true, reason: null, method: 'open-hand', side, width, height,
          startMs: samples[0].timestampMs, endMs: timestampMs, sampleCount: samples.length, ...stats })
        samples.length = 0
        return baseline
      }
      samples.shift()
    }
    return { ready: false, reason, heldMs: timestampMs - samples[0].timestampMs }
  }
  return { push }
}

// Only inspect the lead-in. The target pose itself can never complete a hold.
export function findOpenHandCalibration(frames, firstTargetMs, options) {
  if (!Number.isFinite(firstTargetMs) || firstTargetMs < 0) throw new Error('A first target time is required.')
  const detector = createOpenHandCalibration(options)
  let result = { ready: false, reason: 'no-lead-in', heldMs: 0 }
  for (const frame of frames) {
    if (frame.timestampMs >= firstTargetMs) break
    result = detector.push(frame)
    if (result.ready) break
  }
  return result
}
