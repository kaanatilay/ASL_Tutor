import { motionError } from './motionMarks.js'
import { normalizeHand } from './normalization.js'
import { fixedFrameLimitMs, frameAtTime } from './recordingData.js'

// Availability for a single signing hand. Keep the reason for inspection
// even when several different failures share the same timeline color.
function classify(frame, expectedHand, includePose = false) {
  if (!frame) return { status: 'missing', reason: 'no-sample' }
  if (!frame.hands.length) return { status: 'missing', reason: 'no-hand' }
  if (frame.hands.length > 1) return { status: 'uncertain', reason: 'multiple-hands' }
  const hand = normalizeHand(frame.hands[0])
  if (!hand.valid) return { status: 'uncertain', reason: hand.reason }
  if (hand.warnings.length) return { status: 'uncertain', reason: hand.warnings[0] }
  if (hand.handedness[0].categoryName !== expectedHand) {
    return { status: 'uncertain', reason: 'unexpected-hand' }
  }
  // The combined track can reuse the exact pose that passed quality checks.
  // Timeline-only callers do not need to keep the 3D data for every frame.
  const usable = { status: 'usable', reason: null }
  if (includePose) {
    usable.handshape = hand.normalizedLandmarks
    usable.palmOrientation = hand.palmOrientation
  }
  return usable
}

// Clip each span to the requested window. Adjacent uncertain and missing
// spans belong to one uninterrupted gap until usable tracking resumes.
function summarize(spans, startMs, endMs) {
  let usableMs = 0, longestGapMs = 0, gapMs = 0
  for (const span of spans) {
    const duration = Math.min(endMs, span.endMs) - Math.max(startMs, span.startMs)
    if (duration <= 0) continue
    if (span.status === 'usable') {
      usableMs += duration
      gapMs = 0
    } else {
      gapMs += duration
      longestGapMs = Math.max(longestGapMs, gapMs)
    }
  }
  return { startMs, endMs, usableMs, longestGapMs, coveragePercent: 100 * (usableMs / (endMs - startMs)) }
}

// Select the same observations for preview, scale and normalization. A mark
// exactly 75 ms after a sparse fixed sample still sees that frame, but the
// gap immediately following it contributes no extra observed time.
export function* motionSpans(frames, source, spans, motion) {
  if (!motion) return
  const { startMs, endMs } = motion
  for (const span of spans) {
    if (span.startMs > endMs) break
    if (span.endMs < startMs) continue
    if (span.endMs === startMs && (source || span.status !== 'usable' ||
        frameAtTime(frames, span.startMs) !== frameAtTime(frames, startMs))) continue
    if (span.startMs === endMs && span.reason === 'no-sample' && frameAtTime(frames, endMs, source)) continue
    yield span
  }
}

// Accept validated landmark data and ordered target times in milliseconds.
// Source frames stay visible until the next frame. For legacy fixed tracks,
// match the preview's 75 ms limit so an absent sample cannot hide a long gap.
export function analyzeMotionQuality({ frames, startMs, endMs, extraction }, timesMs, expectedHand = 'Right', includePose = false) {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs >= endMs ||
      timesMs.some(t => t !== null && !Number.isFinite(t)) || motionError(startMs, timesMs, endMs)) {
    throw new Error('Invalid motion interval or target times.')
  }
  const source = extraction?.timing === 'source'
  const spans = []
  function append(from, to, frame) {
    if (to > from) spans.push({ startMs: from, endMs: to, ...classify(frame, expectedHand, includePose) })
  }
  append(startMs, Math.min(frames[0]?.timestampMs ?? endMs, endMs), null)
  frames.forEach((frame, i) => {
    const from = Math.max(startMs, frame.timestampMs)
    const until = Math.min(endMs, frames[i + 1]?.timestampMs ?? endMs)
    const visibleUntil = source ? until : Math.min(until, frame.timestampMs + fixedFrameLimitMs)
    append(from, visibleUntil, frame)
    append(Math.max(from, visibleUntil), until, null)
  })

  // A target at End uses the last visible sample. Unset slots retain their
  // positions and do not count as failures or define a motion boundary.
  const targets = timesMs.map(timeMs => {
    if (timeMs === null) return { timeMs, status: 'unset', reason: null }
    return { timeMs, ...classify(frameAtTime(frames, timeMs, source), expectedHand) }
  })
  const marked = timesMs.filter(t => t !== null)
  return {
    spans, targets, sampleCount: frames.length, markedCount: marked.length,
    usableTargets: targets.filter(t => t.status === 'usable').length,
    interval: summarize(spans, startMs, endMs),
    motion: marked.length >= 2 ? summarize(spans, marked[0], marked.at(-1)) : null,
  }
}
