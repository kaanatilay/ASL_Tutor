import { analyzeMotionQuality, motionSpans } from './motionQuality.js'
import { palmSize, summarizePalmSizes } from './openHandCalibration.js'
import { frameAtTime } from './recordingData.js'

// The detector reports image-relative units. Check against this recording's
// geometry and signing hand, independent of the other recording's resolution.
function calibrationIssue(baseline, width, height, side) {
  if (!baseline?.ready) return baseline?.reason ?? 'no-calibration'
  if (baseline.method !== 'open-hand' || !Number.isFinite(baseline.scale) || baseline.scale <= 0) {
    return 'invalid-calibration'
  }
  if (baseline.width !== width || baseline.height !== height) return 'resolution-changed'
  if (baseline.side !== side) return 'hand-changed'
  return null
}

// Call once per completed track. Supply the marked times in ms, or the
// gesture boundaries for an attempt. Exclude lead-in and recovery poses.
export function estimateMotionScales(landmarks, timesMs, { width, height, side = 'Right' }, baseline) {
  if (![width, height].every(n => Number.isFinite(n) && n > 0) || !['Right', 'Left'].includes(side)) {
    throw new Error('Motion scale requires video dimensions and a valid hand side.')
  }
  const issue = calibrationIssue(baseline, width, height, side)
  const openHand = issue ? null : Object.freeze({ ...baseline })
  const { motion, spans } = analyzeMotionQuality(landmarks, timesMs, side)
  const source = landmarks.extraction?.timing === 'source'
  const sizes = []
  let invalidSizes = 0
  // Each usable sample counts once, including the image visible at T1.
  // Retain the same endpoint convention as motionTrajectory.
  for (const span of motionSpans(landmarks.frames, source, spans, motion)) {
    if (span.status !== 'usable') continue
    const frame = frameAtTime(landmarks.frames, span.startMs, source)
    const size = palmSize(frame.hands[0].landmarks, width, height)
    if (size === null) invalidSizes++
    else sizes.push(size)
  }
  const stats = summarizePalmSizes(sizes)
  const median = stats && Object.freeze({ method: 'motion-median', width, height, side,
    startMs: motion.startMs, endMs: motion.endMs, sampleCount: sizes.length, invalidSizes, ...stats })
  const medianIssue = !motion ? 'missing-gesture-bounds'
    : stats ? null : invalidSizes ? 'invalid-palm-size' : 'no-usable-samples'
  return Object.freeze({ openHand, median, calibrationIssue: issue, medianIssue })
}

// Compare like with like. A fallback changes neither stored calibration.
// Withhold both divisors if a compatible pair cannot be formed.
export function selectMotionScales(reference, attempt) {
  const calibrated = Boolean(reference.openHand && attempt.openHand)
  const key = calibrated ? 'openHand' : 'median'
  const ready = Boolean(reference[key] && attempt[key])
  const fallback = calibrated ? null : Object.freeze({
    reference: reference.calibrationIssue, attempt: attempt.calibrationIssue,
  })
  return Object.freeze({
    ready, method: ready ? reference[key].method : null, fallback,
    reference: ready ? reference[key] : null, attempt: ready ? attempt[key] : null,
    unavailable: ready ? null : Object.freeze({ reference: reference.medianIssue, attempt: attempt.medianIssue }),
  })
}
