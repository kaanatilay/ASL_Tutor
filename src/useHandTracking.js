import { meter } from './performanceMetrics.js'
import { useEffect, useState } from 'react'
import { HandLandmarker } from '@mediapipe/tasks-vision'

import { createHandPresence, updateHandPresence, getHandDisplay, HAND_SIDES } from './handPresence'
import { loadLiveTracker } from './liveTracker.js'
import { createFrameTracker } from './frameTracker.js'


// Convert normalized landmarks into the full, centered video's pixel coordinates.
// Matching object-fit: contain accounts for empty margins without cropping the image.
export function drawHands(canvas, video, hands) {
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  canvas.width = Math.round(width * window.devicePixelRatio)
  canvas.height = Math.round(height * window.devicePixelRatio)
  const context = canvas.getContext('2d')
  context.scale(window.devicePixelRatio, window.devicePixelRatio)
  context.clearRect(0, 0, width, height)
  const scale = Math.min(width / video.videoWidth, height / video.videoHeight)
  const imageWidth = video.videoWidth * scale
  const imageHeight = video.videoHeight * scale
  const offsetX = (width - imageWidth) / 2
  const offsetY = (height - imageHeight) / 2

  for (const hand of hands) {
    const points = hand.map(point => ({ x: offsetX + point.x * imageWidth, y: offsetY + point.y * imageHeight }))
    const xs = points.map(point => point.x)
    const ys = points.map(point => point.y)
    const left = Math.min(...xs)
    const top = Math.min(...ys)
    const right = Math.max(...xs)
    const bottom = Math.max(...ys)
    const side = Math.max(right - left, bottom - top) + 24
    context.strokeStyle = '#22c55e'
    context.lineWidth = 3
    context.strokeRect((left + right - side) / 2, (top + bottom - side) / 2, side, side)

    context.strokeStyle = '#123873'
    context.lineWidth = 3
    for (const { start, end } of HandLandmarker.HAND_CONNECTIONS) {
      context.beginPath()
      context.moveTo(points[start].x, points[start].y)
      context.lineTo(points[end].x, points[end].y)
      context.stroke()
    }
    context.fillStyle = '#ef3340'
    for (const point of points) {
      context.beginPath()
      context.arc(point.x, point.y, 4, 0, Math.PI * 2)
      context.fill()
    }
  }
  // Let additional overlays share this exact scale and high-DPI transform.
  return { context, offsetX, offsetY, imageWidth, imageHeight }
}

// Own the model and animation loop for one camera session. All processing is local;
// network requests download runtime/model assets only, never camera frames.
export default function useHandTracking(cameraState, videoRef, canvasRef, handSampleRef, recognitionRef) {
  const [feedback, setFeedback] = useState('Loading hand tracker… This may take a moment on first use.')
  const [handStatus, setHandStatus] = useState([])
  useEffect(() => {
    if (cameraState !== 'on') return
    let disposed = false
    let animationId, videoId, video, path, reason, backend
    let previousTick
    const presence = createHandPresence()
    let lastStatusTime = -Infinity
    let lastFeedback = ''
    // Defer loading feedback so the effect does not synchronously trigger a render.
    Promise.resolve().then(() => {
      if (!disposed) setFeedback('Loading hand tracker… This may take a moment on first use.')
    })

    // Stop callbacks before releasing resources so a late response cannot
    // repopulate the next camera session with stale landmarks.
    function cleanup() {
      disposed = true
      handSampleRef.current = null
      cancelAnimationFrame(animationId)
      if (videoId != null) video.cancelVideoFrameCallback(videoId)
      tracker.stop()
    }

    function failure() {
      cleanup()
      setHandStatus([])
      setFeedback('Tracking unavailable. Check your connection and restart the camera.')
      const canvas = canvasRef.current
      canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height)
    }

    // Preserve the existing recognition clock: samples become available when
    // inference completes. Measure submission-to-result delay independently.
    function receive(result, cost, start) {
      try {
        const now = performance.now()
        const snapshot = updateHandPresence(presence, result, now)
        handSampleRef.current = snapshot
        if (import.meta.env.DEV) meter?.detect(now, cost, snapshot.Right.tracked,
          snapshot.Left.tracked, now - start, path, reason, backend)
        // Deliver each new result once, independently of viewer rendering.
        recognitionRef.current?.(snapshot, now)
        if (canvasRef.current) drawHands(canvasRef.current, video, result.landmarks)
      } catch { failure() }
    }

    // Prefer actual presented frames. Older browsers poll the video clock
    // from the display loop and may estimate fewer or more frames.
    function submit(identity) {
      if (video.readyState < 2 || !video.videoWidth) return
      const state = tracker.frame(video, identity, performance.now())
      if (import.meta.env.DEV && state) meter?.frame(state === 'skipped')
    }

    function presented(_, metadata) {
      if (disposed) return
      try {
        videoId = video.requestVideoFrameCallback(presented)
        submit(metadata.mediaTime)
      } catch { failure() }
    }

    function tick() {
      if (disposed) return
      try {
        if (!video.requestVideoFrameCallback) submit(video.currentTime)
        const now = performance.now()
        if (import.meta.env.DEV && previousTick != null) meter?.ui(now - previousTick)
        previousTick = now
        if (now - lastStatusTime >= 100) {
          lastStatusTime = now
          const status = HAND_SIDES.map(side => getHandDisplay(handSampleRef.current, side, now))
          setHandStatus(status)
          const count = status.filter(hand => hand.live).length
          const message = status.some(hand => hand.warning)
            ? 'Hand identification uncertain. Keep your hands clearly visible and separated; holding the last reliable pose briefly.'
            : count ? `Mirroring ${count} ${count === 1 ? 'hand' : 'hands'}. Scores indicate left/right identification, not joint accuracy.`
              : 'Tracker ready. Bring one or two hands clearly into view.'
          if (message !== lastFeedback) { lastFeedback = message; setFeedback(message) }
        }
        if (!disposed) animationId = requestAnimationFrame(tick)
      } catch { failure() }
    }

    const tracker = createFrameTracker({
      makeWorker: typeof Worker === 'function' && typeof createImageBitmap === 'function' &&
        typeof OffscreenCanvas === 'function'
        ? name => new Worker(new URL('./tracking.worker.js', import.meta.url), { type: 'module', name })
        : null,
      capture: source => createImageBitmap(source),
      loadFallback: loadLiveTracker,
      onResult: receive,
      onError: failure,
      onReady(mode, cause, delegate) {
        path = mode
        backend = delegate
        reason = cause
        // Runtime fallback reuses the same camera and scheduled callbacks.
        if (video) return
        video = videoRef.current
        if (!video) return failure()
        setFeedback('Tracker ready. Bring one or two hands into view.')
        if (video.requestVideoFrameCallback) videoId = video.requestVideoFrameCallback(presented)
        animationId = requestAnimationFrame(tick)
      },
    })
    tracker.start()
    return cleanup
  }, [cameraState, videoRef, canvasRef, handSampleRef, recognitionRef])
  return { feedback: cameraState === 'on' ? feedback : 'Enable the camera to start hand tracking.', handStatus: cameraState === 'on' ? handStatus : [] }
}



