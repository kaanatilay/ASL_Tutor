import { analyzeMotionIntervals } from './motionIntervals.js'

// Locate a point along the observed polyline. Interpolate only within
// one tracked step so the window spans the same distance at different speeds.
function atDistance(path, distance) {
  let lo = 0
  let hi = path.length - 1
  while (hi - lo > 1) {
    const mid = Math.floor((hi + lo) / 2)
    if (path[mid].distance < distance) lo = mid
    else hi = mid
  }
  const a = path[lo]
  const b = path[hi]
  const fraction = (distance - a.distance) / (b.distance - a.distance)
  return { x: a.x + fraction * (b.x - a.x), y: a.y + fraction * (b.y - a.y) }
}

// Keep the first sample of each exact hold. Distance restarts at each gap.
function profile(samples, run, landmark, span) {
  const path = []
  for (let index = run.firstIndex; index <= run.lastIndex; index++) {
    const { x, y } = samples[index].points[landmark]
    const prev = path.at(-1)
    const length = prev ? Math.hypot(x - prev.x, y - prev.y) : 0
    if (prev && !length) continue
    path.push({ index, x, y, distance: (prev?.distance ?? 0) + length })
  }

  // Compare incoming and outgoing chords. A loop returning to the same
  // point has no usable chord. Missing support is distinct from straight.
  const total = path.at(-1).distance
  const values = path.map(({ index, x, y, distance }) => {
    const empty = { index, degrees: null, curvature: null, peak: false }
    if (distance < span || total - distance < span) return empty
    const a = atDistance(path, distance - span)
    const b = atDistance(path, distance + span)
    const u = x - a.x, v = y - a.y, w = b.x - x, z = b.y - y
    if (Math.min(Math.hypot(u, v), Math.hypot(w, z)) <= span * 1e-12) return empty
    const angle = Math.atan2(u * z - v * w, u * w + v * z)
    const radians = angle === -Math.PI ? Math.PI : angle
    return { index, degrees: radians * 180 / Math.PI, curvature: radians / span, peak: false }
  })

  // Local maxima are candidates only. Require evidence on both sides
  // and choose the first sample of a flat maximum.
  for (let j = 1; j < values.length - 1; j++) {
    const [left, center, right] = values.slice(j - 1, j + 2).map(p => p.degrees)
    values[j].peak = left !== null && center !== null && right !== null &&
      Math.abs(center) > Math.abs(left) && Math.abs(center) >= Math.abs(right)
  }
  return values
}

// Call with different positive spans (hand units per side) to compare
// localized corners with distributed bends without using target labels.
export function measureMotionTurns(track, span) {
  if (!Number.isFinite(span) || span <= 0) throw new RangeError('Expected a positive turn span')
  const analysis = analyzeMotionIntervals(track)
  if (!analysis.ready) return analysis
  const runs = analysis.runs.map(run => ({
    ...run,
    landmarks: Array.from({ length: 21 }, (_, i) => profile(track.samples, run, i, span)),
  }))
  return { ready: true, selected: track.selected, span, runs }
}
