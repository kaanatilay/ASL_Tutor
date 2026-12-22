// Development instrumentation collects counts and timings only. No camera
// frames, landmarks, recognized letters or reference recordings enter this log.
import { FREE_MAXIMUM_GAP_MS, FREE_CONFIRMATION_MS, FREE_WINDOW_MS, FREE_MINIMUM_SAMPLES,
  FREE_MINIMUM_SPAN_MS } from './freeRecognition.js'

// Keep the baseline counter comparable when recognition timing changes.
export const BASELINE_GAP_MS = 150
function emptyDecisions() {
  return { collecting: 0, missing: 0, interrupted: 0, unavailable: 0, unsure: 0, pending: 0, confirmed: 0 }
}

const round = value => Math.round(value * 100) / 100
function summary(values) {
  if (!values.length) return { meanMs: null, maxMs: null }
  return { meanMs: round(values.reduce((sum, n) => sum + n, 0) / values.length), maxMs: round(Math.max(...values)) }
}

// Keep timestamps across reporting intervals so gaps at a boundary count once.
export function createMeter(start) {
  let lastTracking = null
  let frames = 0, gaps = 0, longest = 0, rightOnly = 0, noHands = 0, unsure = 0
  let bothHands = 0, leftOnly = 0
  const tracking = [], recognition = []
  // Count only frames observed by the page. Hardware drops are unknown.
  let observed = 0, skipped = 0, path, fallbackReason, backend
  const delays = [], uiGaps = [], samples = []
  let decisions = emptyDecisions(), resetGaps = 0
  return {
    decision(state) { decisions[state]++ },
    frame(busy) { observed++; if (busy) skipped++ },
    ui(gap) { uiGaps.push(gap) },
    windowSize(count) { samples.push(count) },
    render() { frames++ },
    detect(now, cost, right, left, delay, mode, reason, delegate) {
      path = mode
      backend = delegate
      fallbackReason = reason
      if (delay != null) delays.push(delay)
      if (lastTracking !== null) {
        const gap = now - lastTracking
        if (gap >= BASELINE_GAP_MS) gaps++
        if (gap >= FREE_MAXIMUM_GAP_MS) resetGaps++
        longest = Math.max(longest, gap)
      }
      lastTracking = now
      tracking.push(cost)
      if (right && left) bothHands++
      if (!right && left) leftOnly++
      if (right && !left) rightOnly++
      if (!right && !left) noHands++
    },
    match(cost, candidate) {
      recognition.push(cost)
      if (!candidate) unsure++
    },
    sample(now) {
      const durationMs = now - start
      if (durationMs <= 0) return null
      const row = {
        decisions, resetGaps,
        path, backend, fallbackReason, observedFps: round(observed * 1000 / durationMs), skipped,
        resultDelay: summary(delays), uiGap: summary(uiGaps),
        meanSamples: samples.length ? round(samples.reduce((a, b) => a + b, 0) / samples.length) : null,
        durationMs: round(durationMs), renderFps: round(frames * 1000 / durationMs),
        trackerFps: round(tracking.length * 1000 / durationMs),
        tracker: summary(tracking), matcher: summary(recognition),
        gaps, longestGapMs: round(longest), detections: tracking.length,
        rightOnly, leftOnly, bothHands, noHands, comparisons: recognition.length, unsure,
      }
      start = now
      frames = gaps = longest = rightOnly = noHands = unsure = 0
      bothHands = leftOnly = 0
      tracking.length = recognition.length = 0
      observed = skipped = delays.length = uiGaps.length = samples.length = 0
      decisions = emptyDecisions()
      resetGaps = 0
      return row
    },
  }
}

// The Practice page owns the active meter, independent of the panel disclosure.
export let meter = null
export function setMeter(next) { meter = next }

// Preserve every completed interval until reset. Flush partial intervals before
// changing conditions so that a short test or a toggle never loses samples.
export function createPerformanceRun() {
  const intervals = []
  let elapsedMs = 0
  let active = null
  let settings = null
  return {
    begin(now, { demoMode, paused, cameraOn, freePractice }) {
      settings = { mode: demoMode ? 'demo' : 'live', mirror: !demoMode && !paused, cameraOn, freePractice }
      active = createMeter(now)
      return active
    },
    flush(now) {
      const sample = active?.sample(now)
      if (!sample || !sample.durationMs) return
      intervals.push({ startMs: elapsedMs, ...settings, ...sample })
      elapsedMs = round(elapsedMs + sample.durationMs)
    },
    // Timer includes measured foreground time only. Hidden tabs are excluded.
    status() {
      return { elapsedMs, count: intervals.length, row: intervals.at(-1) }
    },
    report() {
      return { version: 4, gapThresholdMs: BASELINE_GAP_MS, elapsedMs, intervals: [...intervals],
        recognition: { windowMs: FREE_WINDOW_MS, minimumSamples: FREE_MINIMUM_SAMPLES,
          minimumSpanMs: FREE_MINIMUM_SPAN_MS, maximumGapMs: FREE_MAXIMUM_GAP_MS, confirmationMs: FREE_CONFIRMATION_MS } }
    },
  }
}
