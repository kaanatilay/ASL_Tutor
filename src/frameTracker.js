// Only one inference can run. While busy remember that the video advanced,
// without allocating or queuing bitmaps for intermediate frames.
export function createFrameTracker({ makeWorker, capture, loadFallback, onReady, onResult, onError }) {
  let worker, model, timeout, retryWorker
  let latestVideo = null
  let stopped = false, busy = false, ready = false, sentAt = 0
  let previousFrame = -1

  function releaseWorker() {
    clearTimeout(timeout)
    latestVideo = null
    ready = busy = false
    worker?.terminate()
    worker = null
  }

  // Only return to the page thread if no usable worker remains.
  async function fallback(reason) {
    releaseWorker()
    try {
      const local = await loadFallback()
      if (stopped) return local.close()
      model = local
      ready = true
      onReady('main', reason, 'CPU')
    } catch {
      if (!stopped) onError()
    }
  }

  function start(backend = 'GPU', reason) {
    if (stopped) return
    if (!makeWorker) return fallback('unsupported')
    try {
      const active = worker = makeWorker(backend)
      // Some browsers can create the GPU model but fail on its first frame.
      // Retry in a fresh CPU worker so normal UI rendering stays independent.
      const fail = () => {
        if (worker !== active) return
        const phase = ready ? 'processing' : 'startup'
        if (backend === 'CPU') return fallback(phase)
        releaseWorker()
        start('CPU', 'GPU ' + phase)
      }
      retryWorker = fail
      active.onerror = active.onmessageerror = fail
      timeout = setTimeout(fail, 30000)
      active.onmessage = ({ data }) => {
        if (worker !== active) return
        clearTimeout(timeout)
        if (data.failed) return fail()
        if (data.ready) {
          ready = true
          onReady('worker', reason, backend)
        } else {
          busy = false
          onResult(data.result, data.cost, sentAt)
          // Copy only the newest presented frame once the previous one returns.
          if (latestVideo && !stopped) {
            const source = latestVideo
            latestVideo = null
            submit(source, performance.now())
          }
        }
      }
    } catch {
      releaseWorker()
      if (backend === 'GPU') start('CPU', 'GPU startup')
      else fallback('startup')
    }
  }

  // Never enqueue a second request. Use the camera's presentation identity
  // for deduplication and the monotonic page clock for MediaPipe timestamps.
  function frame(video, identity, now) {
    if (stopped || !ready || identity === previousFrame) return
    previousFrame = identity
    if (busy) {
      const replaced = Boolean(latestVideo)
      latestVideo = video
      return replaced ? 'skipped' : 'waiting'
    }
    submit(video, now)
    return 'submitted'
  }

  function submit(video, now) {
    sentAt = now
    if (model) {
      const result = model.detectForVideo(video, now)
      onResult(result, performance.now() - now, now)
    } else {
      busy = true
      const active = worker
      const fail = retryWorker
      timeout = setTimeout(fail, 5000)
      Promise.resolve().then(() => capture(video)).then(bitmap => {
        if (active !== worker) return bitmap.close()
        try {
          active.postMessage({ bitmap, timestamp: now }, [bitmap])
        } catch {
          bitmap.close()
          fail()
        }
      }).catch(fail)
    }
  }

  function stop() {
    stopped = true
    releaseWorker()
    model?.close()
    model = null
  }
  return { start, frame, stop }
}
