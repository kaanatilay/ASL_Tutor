import { frameAtTime } from './recordingData.js'
import { motionSpans } from './motionQuality.js'

// Use the same visible samples as the preview. Keep raw image coordinates
// separate from display pixels and preserve the original slot numbers.
export function motionTrajectory(frames, source, report, index) {
  const { motion, spans, targets } = report
  const segments = [], markers = []
  function point(timeMs) {
    const frame = frameAtTime(frames, timeMs, source)
    const { x, y } = frame.hands[0].landmarks[index]
    return { x, y, timeMs, sampleMs: frame.timestampMs }
  }

  targets.forEach(({ status, timeMs }, i) => {
    if (status === 'usable') markers.push({ ...point(timeMs), number: i + 1 })
  })
  if (!motion) return { segments, markers }

  // Clip the first visible sample to the first mark. A gap always starts
  // a new stroke, even if there are no usable points until the final mark.
  let segment
  for (const span of motionSpans(frames, source, spans, motion)) {
    if (span.status !== 'usable') {
      segment = null
      continue
    }
    if (!segment) {
      segment = []
      segments.push(segment)
    }
    segment.push(point(Math.max(span.startMs, motion.startMs)))
  }
  return { segments, markers }
}
