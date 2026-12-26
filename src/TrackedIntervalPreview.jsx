import { useEffect, useMemo, useRef, useState } from 'react'
import { frameAtTime } from './recordingData.js'
import { drawHands } from './useHandTracking.js'
import MotionDiagnostics from './MotionDiagnostics.jsx'
import MotionOverlays from './MotionOverlays.jsx'
import { analyzeMotionQuality } from './motionQuality.js'
import { motionTrajectory } from './motionTrajectory.js'
import { drawTrajectory } from './drawTrajectory.js'

export default function TrackedIntervalPreview({ url, result }) {
  const videoRef = useRef(null)
  const canvasRef = useRef(null)
  const { start, end, frames, letter } = result
  const source = result.extraction?.timing === 'source'
  const detected = frames.filter(frame => frame.hands.length > 0).length
  const [options, update] = useState({ hands: true, path: true, markers: true,
    index: letter === 'J' ? 20 : 8, mode: 'complete' })

  // Convert editor seconds once per edit. Cards and paths share the same
  // quality decisions, even when a target moves without retracking.
  const report = useMemo(() => result.targets && analyzeMotionQuality({
    startMs: start * 1000, endMs: end * 1000, frames, extraction: result.extraction,
  }, result.targets.map(t => t === null ? null : t * 1000)),
  [start, end, frames, result.extraction, result.targets])
  const trajectory = useMemo(() => report && motionTrajectory(frames, source, report, options.index),
    [frames, source, report, options.index])

  // Reuse the recorded samples while playing or scrubbing. No tracking runs here.
  useEffect(() => {
    let animation
    function render() {
      const video = videoRef.current
      // A queued frame can run after a draft switch detaches the old player.
      if (!video || !canvasRef.current) return
      const time = video.currentTime
      if (!video.paused && time >= end) {
        video.pause()
        video.currentTime = end
      }
      if (video.videoWidth) {
        // Motion targets can sit at End. Show the final tracked sample there.
        const frame = time >= start && (time < end || (result.targets && time === end))
          ? frameAtTime(frames, time * 1000, source) : null
        const hands = frame && options.hands ? frame.hands.map(hand => hand.landmarks) : []
        const view = drawHands(canvasRef.current, video, hands)
        if (trajectory) drawTrajectory(view, trajectory, options, time * 1000)
      }
      animation = requestAnimationFrame(render)
    }
    animation = requestAnimationFrame(render)
    return () => cancelAnimationFrame(animation)
  }, [start, end, frames, source, result.targets, trajectory, options])

  return <section className="annotation-panel" aria-label="Tracked interval">
    <h2>Tracked interval · {letter}</h2>
    <p>{result.targets ? 'Motion' : 'Static'} · {source ? 'Source frames (WebCodecs)' : 'Fixed 20 Hz'}</p>
    {report ? <>
      <MotionDiagnostics report={report} videoRef={videoRef} />
      <MotionOverlays options={options} update={update} hasMotion={Boolean(report.motion)} />
    </>
      : <p>{detected} of {frames.length} samples with a detected hand. {frames.length - detected} without.</p>}
    <div className="inspection-stage">
      <video ref={videoRef} src={url} aria-label="Landmark preview" controls playsInline preload="metadata"
        onLoadedMetadata={event => { event.currentTarget.currentTime = start }}
        onPlay={event => {
          const video = event.currentTarget
          if (video.currentTime < start || video.currentTime >= end) video.currentTime = start
        }}
        onSeeking={event => {
          const video = event.currentTarget
          if (video.currentTime < start) video.currentTime = start
          if (video.currentTime > end) video.currentTime = end
        }} />
      <canvas ref={canvasRef} aria-hidden="true" />
    </div>
  </section>
}
