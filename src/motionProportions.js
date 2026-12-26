import { measureMotionDistances } from './motionDistances.js'

// Include every observed point between the endpoints. A curved stroke
// can reach its widest or highest point well before its final target.
function extent(samples, range, landmark) {
  if (!range.canMeasurePath) return { width: null, height: null, aspectRatio: null }
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
  for (let j = range.fromIndex; j <= range.toIndex; j++) {
    const { x, y } = samples[j].points[landmark]
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  const width = right - left
  const height = bottom - top
  return { width, height, aspectRatio: height > 0 ? width / height : null }
}

// Compare stroke lengths using the same observed steps as the distance
// module. Only report a set of shares when every interval is accounted for.
export function measureMotionProportions(track) {
  const distances = measureMotionDistances(track)
  if (!distances.ready) return distances
  const { gesture, intervals, selected } = distances
  const complete = gesture.canMeasurePath && intervals.every(t => t.canMeasurePath)
  function measure(range) {
    const landmarks = range.landmarks.map(({ traveledDistance }, i) => {
      const bounds = extent(track.samples, range, i)
      const total = gesture.landmarks[i].traveledDistance
      if (range === gesture) return { ...bounds, traveledDistance }
      const pathShare = complete && total > 0 ? traveledDistance / total : null
      return { ...bounds, traveledDistance, pathShare }
    })
    return { ...range, landmarks }
  }
  return { ready: true, selected, gesture: measure(gesture), intervals: intervals.map(measure) }
}
