import { useEffect, useRef } from 'react'
import { frameAtTime } from './recordingData.js'
import { drawHands } from './useHandTracking.js'
import MotionDiagnostics from './MotionDiagnostics.jsx'

export default function TrackedIntervalPreview({ url, result }) {
  const videoRef = useRef(null)
  const canvasRef = useRef(null)
  const { start, end, frames, letter } = result
  const source = result.extraction?.timing === 'source'
  const detected = frames.filter(frame => frame.hands.length > 0).length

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
        const frame = time >= start && time < end ? frameAtTime(frames, time * 1000, source) : null
        drawHands(canvasRef.current, video, frame?.hands.map(hand => hand.landmarks) ?? [])
      }
      animation = requestAnimationFrame(render)
    }
    animation = requestAnimationFrame(render)
    return () => cancelAnimationFrame(animation)
  }, [start, end, frames, source])

  return <section className="annotation-panel" aria-label="Tracked interval">
    <h2>Tracked interval · {letter}</h2>
    <p>{result.targets ? 'Motion' : 'Static'} · {source ? 'Source frames (WebCodecs)' : 'Fixed 20 Hz'}</p>
    {result.targets ? <MotionDiagnostics result={result} videoRef={videoRef} />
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
