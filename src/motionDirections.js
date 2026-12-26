import { analyzeMotionIntervals } from './motionIntervals.js'

// Image coordinates increase right and down. Keep the measured length so
// experiments can distinguish short movements from unavailable endpoints.
function direction(a, b, minStep) {
  if (!a || !b) return { length: null, degrees: null, status: 'unavailable' }
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = Math.hypot(dx, dy)
  if (length === 0) return { length, degrees: null, status: 'stationary' }
  if (length < minStep) return { length, degrees: null, status: 'short' }
  return { length, degrees: Math.atan2(dy, dx) * 180 / Math.PI, status: 'measured' }
}

// Shortest signed rotation, clockwise positive. Exact reversals use +180
// by convention since neither turn direction can be inferred.
function turn(previous, current) {
  if (previous == null || current === null) return null
  const delta = current - previous
  return delta <= -180 ? delta + 360 : delta > 180 ? delta - 360 : delta
}

// minStep is an experimental length floor in normalized hand units.
// Default to raw observations until we validate a noise threshold.
export function measureMotionDirections(track, minStep = 0) {
  if (!Number.isFinite(minStep) || minStep < 0) throw new RangeError('Invalid minimum step length')
  const analysis = analyzeMotionIntervals(track)
  if (!analysis.ready) return { ...analysis, gesture: null }
  const { samples, selected } = track

  // Net headings can span gaps when both endpoints are known.
  function net(range) {
    const landmarks = Array.from({ length: 21 }, (_, i) => range.canMeasureDisplacement
      ? direction(samples[range.fromIndex].points[i], samples[range.toIndex].points[i], minStep)
      : direction(null, null, minStep))
    return { ...range, landmarks }
  }

  // Compare only adjacent valid headings in the same continuous run.
  // Each turn belongs to the shared sample at fromIndex.
  const runs = analysis.runs.map(run => {
    const steps = []
    for (let j = run.firstIndex + 1; j <= run.lastIndex; j++) {
      const previous = steps.at(-1)
      const landmarks = samples[j].points.map((point, i) => {
        const heading = direction(samples[j - 1].points[i], point, minStep)
        return { ...heading, turnDegrees: turn(previous?.landmarks[i].degrees, heading.degrees) }
      })
      steps.push({ fromIndex: j - 1, toIndex: j, landmarks })
    }
    return { ...run, steps }
  })
  return { ready: true, selected, minStep, runs,
    intervals: analysis.intervals.map(net), gesture: net(analysis.gesture) }
}
