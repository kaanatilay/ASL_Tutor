import { analyzeMotionIntervals } from '../src/motionIntervals.js'
import { measureMotionProportions } from '../src/motionProportions.js'
import { measureMotionTurns } from '../src/motionTurns.js'
import { measureMotionDirections } from '../src/motionDirections.js'

// A threshold creates holds that interrupt the usual adjacent-turn metric.
// Recount after skipping exact holds, still resetting at tracking gaps.
function sharpAfterHolds(runs, landmark) {
  let count = 0
  for (const run of runs) {
    let previous = null
    for (const step of run.steps) {
      const { degrees } = step.landmarks[landmark]
      if (degrees === null) continue
      const delta = Math.abs(degrees - previous)
      if (previous !== null && delta >= 90 && delta <= 270) count++
      previous = degrees
    }
  }
  return count
}

// Experimental settings only. Each candidate uses current and past samples
// so it can be replayed without peeking ahead or altering source landmarks.
const methods = ['raw', 'threshold', 'average', 'adaptive']

function filterPoint(method, point, previous, history, dt) {
  const dx = point.x - previous.x
  const dy = point.y - previous.y
  const distance = Math.hypot(dx, dy)
  // Compare to the last accepted position so slow motion can accumulate.
  if (method === 'threshold') return distance < .02 ? previous : point
  if (method === 'average') {
    const mean = axis => history.reduce((sum, p) => sum + p[axis], 0) / history.length
    return { x: mean('x'), y: mean('y') }
  }
  // Exponential filter: shorten the response time from 80 to 8 ms as
  // apparent speed approaches four normalized hand units per second.
  const speed = distance * 1000 / dt
  const tau = 80 - 72 * Math.min(1, speed / 4)
  const alpha = 1 - Math.exp(-dt / tau)
  return { x: previous.x + alpha * dx, y: previous.y + alpha * dy }
}

// Share unchanged metadata and pose channels. Reset history at every gap,
// including gaps represented by timestamps alone.
export function replaySmoothing(track, method) {
  if (!methods.includes(method)) throw new RangeError('Unknown smoothing method')
  if (method === 'raw' || !track.ready) return track
  const samples = track.samples.slice()
  for (const { firstIndex, lastIndex } of analyzeMotionIntervals(track).runs) {
    for (let j = firstIndex + 1; j <= lastIndex; j++) {
      const sample = track.samples[j]
      const dt = sample.sampleMs - samples[j - 1].sampleMs
      const window = track.samples.slice(Math.max(firstIndex, j - 2), j + 1)
      const points = sample.points.map((p, i) =>
        filterPoint(method, p, samples[j - 1].points[i], window.map(s => s.points[i]), dt))
      samples[j] = { ...sample, points }
    }
  }
  return { ...track, samples }
}

// Compare a selected fingertip. Short-scale reversals can be intentional,
// so report counts separately from the strongest two broad turn candidates.
export function compareSmoothing(track, landmark) {
  if (!track.ready) return []
  return methods.map(method => {
    const filtered = replaySmoothing(track, method)
    const { gesture, intervals } = measureMotionProportions(filtered)
    const { runs } = measureMotionDirections(filtered)
    const steps = runs.flatMap(r => r.steps)
    const sharp = steps.filter(s => Math.abs(s.landmarks[landmark].turnDegrees) >= 90).length
    const peaks = measureMotionTurns(filtered, .5).runs.flatMap(r => r.landmarks[landmark])
      .filter(p => p.peak)
      .sort((a, b) => Math.abs(b.degrees) - Math.abs(a.degrees))
      .slice(0, 2).sort((a, b) => a.index - b.index)

    // Measure the largest upward recovery after a prior low point in the
    // final stroke. A hook may reach its highest recovery before the end.
    const last = intervals.at(-1)
    let recovery = null
    if (last?.canMeasurePath) {
      let low = -Infinity
      recovery = 0
      for (let j = last.fromIndex; j <= last.toIndex; j++) {
        const y = filtered.samples[j].points[landmark].y
        low = Math.max(low, y)
        recovery = Math.max(recovery, low - y)
      }
    }
    return { method, sharp, sharpAfterHolds: sharpAfterHolds(runs, landmark),
      peaks, recovery, ...gesture.landmarks[landmark],
      shares: intervals.map(t => t.landmarks[landmark].pathShare) }
  })
}
