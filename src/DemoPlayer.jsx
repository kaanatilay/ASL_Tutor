import { useEffect, useMemo, useRef, useState } from 'react'
import HandViewer from './HandViewer.jsx'

import request from './demonstrationRequest.js'

export default function DemoPlayer({ draft, autoplay = false, showSource = true, sourceOnly = false }) {
  const videoRef = useRef(null)
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [playing, setPlaying] = useState(false)
  const [modelReady, setModelReady] = useState(false)
  const [sourceReady, setSourceReady] = useState(false)
  const didAutoplay = useRef(false)
  const [time, setTime] = useState(draft.result.start)
  useEffect(() => {
    const controller = new AbortController()
    let localUrl
    request({ letter: draft.result.letter, id: draft.id, video: '1', revision: draft.revision }, controller.signal)
      .then(blob => {
        if (controller.signal.aborted) return
        localUrl = URL.createObjectURL(blob)
        setUrl(localUrl)
      }).catch(error => { if (!controller.signal.aborted) setError(error.message) })
    return () => { controller.abort(); if (localUrl) URL.revokeObjectURL(localUrl) }
  }, [draft])

  const demo = useMemo(() => ({ ...draft.result, videoRef }), [draft.result])
  const { start, end, pose } = draft.result

  // Wait for both the rig and the seek to the marked start before autoplay.
  useEffect(() => {
    if (!autoplay || !modelReady || !sourceReady || didAutoplay.current) return
    didAutoplay.current = true
    videoRef.current.play().catch(() => setError('Press Play to start the demonstration.'))
  }, [autoplay, modelReady, sourceReady])

  function seek(value) {
    videoRef.current.currentTime = value
    setTime(value)
  }

  // Stop clip playback at the annotated boundary, including on replay.
  useEffect(() => {
    if (!playing) return
    let frame
    function tick() {
      const video = videoRef.current
      if (video.currentTime >= end) {
        video.pause()
        seek(end)
        return
      }
      setTime(video.currentTime)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, end])

  async function play() {
    const video = videoRef.current
    if (!video.paused) return video.pause()
    if (video.currentTime >= end || video.currentTime < start) seek(start)
    try { await video.play() } catch (error) { setError(error.message) }
  }

  const playbackControls = <div className="demo-playback" role="group" aria-label={sourceOnly ? 'Reference playback' : 'Demonstration playback'}>
    <div className="demo-playback-actions">
      <button type="button" disabled={!sourceReady} onClick={play}>{playing ? 'Pause' : 'Play'}</button>
      <button type="button" disabled={!sourceReady || pose === null}
        onClick={() => { videoRef.current.pause(); seek(pose) }}>Target pose</button>
    </div>
    <label className="demo-timeline">
      <input aria-label={sourceOnly ? 'Reference timeline' : 'Demonstration timeline'} type="range" min={start} max={end} step="any" value={time}
        disabled={!sourceReady} onChange={event => seek(event.target.valueAsNumber)} />
      <span>{(time - start).toFixed(1)} / {(end - start).toFixed(1)} s</span>
    </label>
  </div>

  return <>
    {error && <p role="alert">{error}</p>}
    {!url && !error && <p role="status">Loading video…</p>}
    {url && <>
      <div className={showSource && !sourceOnly ? 'comparison-views' : undefined}>
        <div className="inspection-stage" hidden={!showSource}>
          <video ref={videoRef} src={url} aria-label="Source demonstration video" playsInline muted
            onLoadedMetadata={() => seek(start)} onSeeked={() => setSourceReady(true)}
            onLoadedData={event => { if (!event.currentTarget.seeking) setSourceReady(true) }}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
            onError={() => setError('The browser could not play this source video.')} />
          {sourceOnly && playbackControls}
        </div>
        {!sourceOnly && <HandViewer demo={demo} selectedHand="auto" cameraState="off" onModelReady={setModelReady}
          sceneOverlay={playbackControls} />}
      </div>
    </>}
  </>
}

