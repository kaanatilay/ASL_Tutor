import { analyzeMotionIntervals } from './motionIntervals.js'

// Measure signed displacement and its magnitude directly between endpoints.
// Null means unavailable. A stationary step between real samples measures zero.
function measurement(samples, first, last, endpoints) {
  const landmarks = Array.from({ length: 21 }, (_, i) => {
    const point = { dx: null, dy: null, displacement: null, observedDistance: null, traveledDistance: null }
    if (endpoints) {
      const a = samples[first].points[i]
      const b = samples[last].points[i]
      point.dx = b.x - a.x
      point.dy = b.y - a.y
      point.displacement = Math.hypot(point.dx, point.dy)
    }
    return point
  })
  return { stepCount: 0, landmarks }
}

// A partial sum is still useful for inspection. Expose it as a complete
// traveled distance only when the entire path was continuously observed.
function addStep(result, lengths) {
  result.stepCount++
  for (const [i, point] of result.landmarks.entries()) {
    point.observedDistance = (point.observedDistance ?? 0) + lengths[i]
    if (result.canMeasurePath) point.traveledDistance = point.observedDistance
  }
}

// Input is normalizeMotion or normalizeMovement output. All lengths use the
// selected hand-size units in the image plane. No interpolation or smoothing.
export function measureMotionDistances(track) {
  const analysis = analyzeMotionIntervals(track)
  if (!analysis.ready) return { ...analysis, gesture: null }
  const { samples, targets, selected } = track
  const measure = range => ({ ...range,
    ...measurement(samples, range.fromIndex, range.toIndex, range.canMeasureDisplacement) })
  const gesture = measure(analysis.gesture)
  const intervals = analysis.intervals.map(measure)
  const timed = intervals.filter(range => range.status !== 'unset')
  let cursor = 0

  // Only walk consecutive observations within each run. Attribute a step
  // to the interval where its new frame appears (start, end], so a shared
  // target never double-counts a step and an unset slot is never bridged.
  const runs = analysis.runs.map(({ firstIndex, lastIndex }) => {
    const hasStep = lastIndex > firstIndex
    const run = { firstIndex, lastIndex, canMeasurePath: hasStep,
      ...measurement(samples, firstIndex, lastIndex, hasStep) }
    for (let j = firstIndex + 1; j <= lastIndex; j++) {
      const { points, timeMs } = samples[j]
      const previous = samples[j - 1].points
      const lengths = points.map((p, i) => Math.hypot(p.x - previous[i].x, p.y - previous[i].y))
      addStep(run, lengths)
      addStep(gesture, lengths)
      while (cursor < timed.length && timeMs > targets[timed[cursor].toTarget - 1].timeMs) cursor++
      const interval = timed[cursor]
      if (interval && timeMs > targets[interval.fromTarget - 1].timeMs) addStep(interval, lengths)
    }
    return run
  })
  return { ready: true, selected, gesture, intervals, runs }
}
