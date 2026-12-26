import { normalizeMovement } from '../src/motionNormalization.js'
import { analyzeMotionIntervals } from '../src/motionIntervals.js'
import { measureMotionDirections } from '../src/motionDirections.js'
import { compareSmoothing, replaySmoothing } from './motionSmoothing.js'

// Reproduce the per-recording evidence for 6B.2.6. Compare each change
// against the same method on the original track, never a different filter.
export function validateTrajectory(landmarks, times, selected, letter) {
  const track = normalizeMovement(landmarks, times, selected)
  const landmark = letter === 'J' ? 20 : 8
  const variants = trajectoryVariants(track, letter)
  variants.scaled = scaledMovement(landmarks, times, selected)
  return Object.fromEntries(Object.entries(variants).map(([name, input]) => {
    const results = compareSmoothing(input, landmark).filter(t => t.method !== 'average')
    for (const result of results) {
      const filtered = replaySmoothing(input, result.method)
      result.heading = measureMotionDirections(filtered).gesture.landmarks[landmark].degrees
    }
    return [name, results]
  }))
}

// Simulate a smaller projected hand about the center of the image. Apply
// the same factor to calibration before re-running movement normalization.
export function scaledMovement(landmarks, times, selected) {
  const input = structuredClone(landmarks)
  for (const frame of input.frames) {
    for (const hand of frame.hands) {
      for (const p of hand.landmarks) {
        p.x = .5 + .8 * (p.x - .5)
        p.y = .5 + .8 * (p.y - .5)
      }
    }
  }
  return normalizeMovement(input, times, { ...selected, scale: selected.scale * .8 })
}

// Keep annotated frames so sparse replay isolates loss of in-between
// observations. Rebuild visibility and sample links on the shorter timeline.
function sparseReplay(track) {
  const marked = new Set(track.targets.map(t => t.sampleIndex))
  const indices = new Map()
  const samples = []
  track.samples.forEach((s, j) => {
    if (j % 2 && !marked.has(j)) return
    if (samples.length) samples.at(-1).untilMs = s.timeMs
    indices.set(j, samples.length)
    samples.push({ ...s })
  })
  const targets = track.targets.map(t => ({ ...t, sampleIndex: indices.get(t.sampleIndex) }))
  return { ...track, samples, targets }
}

// Tools-only movement probes for complete four-mark J/Z tracks. Retain
// original observations as read-only inputs. Never feed variants to pose
// scoring or storage: their handshape channels have not been transformed.
export function trajectoryVariants(track, letter) {
  const analysis = analyzeMotionIntervals(track)
  if (!analysis.ready || analysis.intervals.length !== 3 ||
      !analysis.intervals.every(t => t.canMeasurePath) || !['J','Z'].includes(letter)) {
    throw new RangeError('Expected a complete four-target J or Z track')
  }
  const { samples, targets } = track
  const [, start, end] = targets.map(t => t.sampleIndex)
  const gapIndex = Math.floor((start + end) / 2)
  const map = transform => ({ ...track, samples: samples.map(transform) })
  const slower = map(s => ({ ...s, timeMs: s.timeMs * 1.5,
    untilMs: s.untilMs * 1.5, sampleMs: s.sampleMs * 1.5 }))
  slower.targets = targets.map(t => ({ ...t, timeMs: t.timeMs * 1.5 }))
  slower.startMs = targets[0].timeMs * 1.5
  slower.endMs = targets.at(-1).timeMs * 1.5

  // Shrink J's final vertical movement around T3. For Z, shorten the
  // middle stroke and translate the last stroke to preserve its length.
  const altered = map((s, j) => ({
    ...s,
    points: s.points.map((p, i) => {
      if (letter === 'J') {
        const y = samples[end].points[i].y
        return j <= end ? p : { ...p, y: y + .5 * (p.y - y) }
      }
      if (j <= start) return p
      const a = samples[start].points[i]
      const b = samples[Math.min(j, end)].points[i]
      return { x: p.x - .3 * (b.x - a.x), y: p.y - .3 * (b.y - a.y) }
    }),
  }))
  return {
    original: track, slower, altered, sparse: sparseReplay(track),
    reversed: map((s, j) => ({ ...s, points: samples.at(-1 - j).points })),
    jitter: map((s, j) => ({ ...s, points: s.points.map(p => ({
      x: p.x + .008 * Math.cos(j * Math.PI), y: p.y + .008 * Math.sin(j * Math.PI / 2),
    })) })),
    gap: map((s, j) => j === gapIndex ? { ...s, status: 'missing', points: null } : s),
  }
}
