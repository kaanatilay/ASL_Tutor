import { analyzeMotionQuality, motionSpans } from './motionQuality.js'
import { frameAtTime } from './recordingData.js'

// Movement uses the image plane. Hand-relative depth is not a measure of
// camera distance. Leave 3D handshape and orientation to normalizeHand.
function validImage(points) {
  return points?.length === 21 && points.every(p => Number.isFinite(p?.x) && Number.isFinite(p?.y))
}

// Supply one side of selectMotionScales and ordered target times in ms.
// For a learner attempt only the gesture boundaries are required.
export function normalizeMovement(landmarks, timesMs, selected) {
  return normalizeTrack(landmarks, timesMs, selected, false)
}

// Build a single time-aligned sequence for either a reference or an attempt.
// points are 2D movement in hand-size units, handshape is 3D in the local
// palm frame, and palmOrientation gives that frame's axes in world space.
export function normalizeMotion(landmarks, timesMs, selected) {
  return normalizeTrack(landmarks, timesMs, selected, true)
}

// Share clipping, origin and target linking across both representations.
function normalizeTrack(landmarks, timesMs, selected, includePose) {
  if (!selected) return { ready: false, reason: 'missing-scale' }
  const { width, height, scale, method, side } = selected
  if (![width, height, scale].every(n => Number.isFinite(n) && n > 0) ||
      !['Right', 'Left'].includes(side) || !['open-hand', 'motion-median'].includes(method)) {
    return { ready: false, reason: 'invalid-scale' }
  }
  if (timesMs.length < 2 || timesMs[0] === null || timesMs.at(-1) === null) {
    return { ready: false, reason: 'missing-gesture-bounds' }
  }
  const { motion, spans, targets } = analyzeMotionQuality(landmarks, timesMs, side, includePose)
  const { startMs, endMs } = motion
  if (method === 'motion-median' && (selected.startMs !== startMs || selected.endMs !== endMs)) {
    return { ready: false, reason: 'scale-interval-changed' }
  }

  // Use the frame visible at T1, even if it began before the mark. Never
  // substitute the calibration wrist or silently advance past a lost start.
  const source = landmarks.extraction?.timing === 'source'
  const at = time => frameAtTime(landmarks.frames, time, source)
  const first = at(startMs)
  if (targets[0].status !== 'usable' || !validImage(first?.hands[0]?.landmarks)) {
    return { ready: false, reason: 'missing-origin', detail: targets[0].reason ?? 'invalid-image-points' }
  }
  const wrist = first.hands[0].landmarks[0]
  const origin = { x: wrist.x, y: wrist.y, sampleMs: first.timestampMs }
  const samples = []
  const indices = new Map()

  // Clip visibility to the gesture but keep source timestamps. Both axes
  // use the same divisor after correcting for the video's aspect ratio.
  for (const span of motionSpans(landmarks.frames, source, spans, motion)) {
    const timeMs = Math.max(startMs, span.startMs)
    const frame = at(timeMs)
    const sample = { timeMs, untilMs: Math.min(endMs, span.endMs),
      sampleMs: span.reason === 'no-sample' ? null : frame?.timestampMs,
      status: span.status, reason: span.reason, points: null }
    if (span.status === 'usable') {
      const points = frame.hands[0].landmarks
      if (validImage(points)) {
        sample.points = points.map(p => ({
          x: (p.x - origin.x) * width / scale,
          y: (p.y - origin.y) * height / scale,
        }))
      } else {
        sample.status = 'uncertain'
        sample.reason = 'invalid-image-points'
      }
      indices.set(frame.timestampMs, samples.length)
    }
    // Keep all three channels on one sample index, including explicit gaps.
    // Invalid image points also disqualify the pose for combined comparison.
    if (includePose) {
      sample.handshape = sample.points ? span.handshape : null
      sample.palmOrientation = sample.points ? span.palmOrientation : null
    }
    samples.push(sample)
  }

  // Multiple target times can refer to one source frame. Preserve the
  // exact annotation times and slot order without duplicating coordinates.
  const marks = targets.map(target => {
    if (target.status !== 'usable') return { ...target, sampleIndex: null }
    const index = indices.get(at(target.timeMs).timestampMs)
    const sample = samples[index]
    return { ...target, status: sample.status, reason: sample.reason, sampleIndex: sample.points ? index : null }
  })
  return { ready: true, startMs, endMs, origin, selected, samples, targets: marks }
}
