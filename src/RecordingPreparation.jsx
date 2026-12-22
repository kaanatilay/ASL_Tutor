import { useEffect, useRef, useState } from 'react'
import { trackInterval } from './intervalTracking.js'
import { openDraft } from './recordingDraft.js'
import RecordingDraftFiles from './RecordingDraftFiles.jsx'
import DemonstrationPreparation from './DemonstrationPreparation.jsx'
import TrackedIntervalPreview from './TrackedIntervalPreview.jsx'
import './RecordingPreparation.css'

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const step = 360 / alphabet.length
const fields = [['start', 'Start'], ['pose', 'Target pose (optional)'], ['end', 'End']]

function angleAt(event) {
  const bounds = event.currentTarget.getBoundingClientRect()
  return Math.atan2(event.clientY - bounds.top - bounds.height / 2,
    event.clientX - bounds.left - bounds.width / 2) * 180 / Math.PI
}

function LetterWheel({ rotation, setRotation, selectedIndex, commit = setRotation }) {
  const drag = useRef(null)

  // Take the shortest angle between pointer samples so crossing ±180° stays smooth.
  function move(event) {
    if (drag.current?.id !== event.pointerId) return
    const angle = angleAt(event)
    drag.current.rotation += (angle - drag.current.angle + 540) % 360 - 180
    drag.current.angle = angle
    setRotation(drag.current.rotation)
  }

  function finish(event) {
    if (drag.current?.id !== event.pointerId) return
    commit(Math.round(drag.current.rotation / step) * step)
    drag.current = null
  }

  return <div className="recording-wheel-area">
    <p>Selected: <strong>{alphabet[selectedIndex]}</strong></p>
    <div className="recording-wheel-marker" aria-hidden="true">▼</div>
    <div className="recording-wheel" role="slider" tabIndex={0} aria-label="Recording letter"
      aria-valuemin={1} aria-valuemax={26} aria-valuenow={selectedIndex + 1} aria-valuetext={alphabet[selectedIndex]}
      onPointerDown={event => {
        if (event.button !== 0 || drag.current) return
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { id: event.pointerId, angle: angleAt(event), rotation }
      }}
      onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
      onKeyDown={event => {
        const directions = { ArrowRight: -1, ArrowDown: -1, ArrowLeft: 1, ArrowUp: 1 }
        if (!(event.key in directions) || drag.current) return
        event.preventDefault()
        commit(rotation + directions[event.key] * step)
      }}>
      <div className="recording-wheel-ring" aria-hidden="true" style={{ transform: `rotate(${rotation}deg)` }}>
        {Array.from(alphabet, (letter, index) => {
          const angle = index * step * Math.PI / 180
          return <span key={letter} className={index === selectedIndex ? 'selected' : undefined}
            style={{ left: `${50 + 42 * Math.sin(angle)}%`, top: `${50 - 42 * Math.cos(angle)}%`,
              transform: `translate(-50%, -50%) rotate(${-rotation}deg)` }}>{letter}</span>
        })}
      </div>
    </div>
    <p className="recording-wheel-help">Hold and drag to turn the wheel.</p>
  </div>
}

function RecordingPreview({ recording, letter }) {
  const { url, openedResult } = recording
  const videoRef = useRef(null)
  const previewEnd = useRef(null)
  const job = useRef(null)
  const [duration, setDuration] = useState(null)
  const [active, setActive] = useState('start')
  const [marks, setMarks] = useState(() => openedResult
    ? { start: openedResult.start, end: openedResult.end, pose: openedResult.pose }
    : { start: null, end: null, pose: null })
  const [mediaError, setMediaError] = useState('')
  const [result, setResult] = useState(openedResult ?? null)
  const [recordingId, setRecordingId] = useState(recording.recordingId ?? null)
  const [busy, setBusy] = useState(false)
  const [trackingStatus, setTrackingStatus] = useState('')
  const [previousLetter, setPreviousLetter] = useState(letter)
  const { start, end, pose } = marks
  const intervalError = start !== null && end !== null && start >= end
    ? 'End must be after start.'
    : pose !== null && ((start !== null && pose < start) || (end !== null && pose >= end))
      ? 'Target pose must be at or after start and before end.' : ''
  const intervalReady = duration !== null && start !== null && end !== null && !intervalError
  const activeIndex = fields.findIndex(([id]) => id === active)

  // Clear results even if the user returns to the previous letter later.
  if (previousLetter !== letter) {
    setPreviousLetter(letter)
    setResult(null)
    setTrackingStatus('')
  }

  // Changing letters or leaving this recording cancels the outstanding work.
  useEffect(() => () => job.current?.abort(), [letter])

  function updateMark(value) {
    setResult(null)
    setTrackingStatus('')
    setMarks(previous => ({ ...previous, [active]: value }))
  }

  // Use the current playhead for the active field and stop any interval preview.
  function setMark() {
    const video = videoRef.current
    previewEnd.current = null
    video.pause()
    updateMark(video.currentTime)
  }

  async function playInterval() {
    const video = videoRef.current
    setMediaError('')
    previewEnd.current = end
    video.currentTime = start
    try {
      await video.play()
    } catch (error) {
      previewEnd.current = null
      if (error.name !== 'AbortError') setMediaError('The interval could not be played.')
    }
  }

  // Publish only a finished run for the exact annotation selected at the start.
  async function track() {
    if (!intervalReady || job.current) return
    const controller = new AbortController()
    const video = videoRef.current
    const originalTime = video.currentTime
    job.current = controller
    previewEnd.current = null
    video.pause()
    setBusy(true)
    setResult(null)
    setTrackingStatus('Loading hand tracker…')
    try {
      const frames = await trackInterval(video, start * 1000, end * 1000, controller.signal,
        percent => setTrackingStatus(`Tracking interval: ${percent}%`))
      if (controller.signal.aborted) return
      setResult({ letter, start, end, pose, frames })
      setTrackingStatus('')
    } catch (error) {
      if (!controller.signal.aborted) setTrackingStatus(`Tracking failed: ${error.message}`)
    } finally {
      if (job.current === controller) {
        job.current = null
        if (video.isConnected) {
          video.currentTime = originalTime
          setBusy(false)
        }
      }
    }
  }

  return <>
    <div className="inspection-stage">
      <video ref={videoRef} src={url} aria-label="Recording preview" controls={!busy} playsInline preload="metadata"
        onLoadedMetadata={event => {
          const seconds = event.currentTarget.duration
          if (Number.isFinite(seconds) && seconds > 0) setDuration(seconds)
          else setMediaError('Choose a video with a known duration.')
        }}
        onError={() => { setDuration(null); setMediaError('This video could not be opened.') }}
        onPause={() => { previewEnd.current = null }}
        onEnded={() => { previewEnd.current = null }}
        onTimeUpdate={event => {
          const video = event.currentTarget
          if (previewEnd.current === null || video.currentTime < previewEnd.current) return
          const boundary = previewEnd.current
          previewEnd.current = null
          video.pause()
          video.currentTime = boundary
        }} />
    </div>
    <section className="annotation-panel" aria-label="Recording interval">
      <div className="recording-marks" role="group" aria-label="Time to adjust">
        {fields.map(([id, label], index) => <button type="button" key={id} aria-pressed={active === id}
          data-reached={index <= activeIndex} onClick={() => setActive(id)}>
          <strong>{label}</strong><span>{marks[id] === null ? 'Unset' : `${marks[id].toFixed(3)} s`}</span>
        </button>)}
      </div>
      <div className="data-actions recording-interval-actions">
        <button type="button" disabled={busy || duration === null} onClick={setMark}>Use current video time</button>
        <button type="button" disabled={busy || marks[active] === null}
          onClick={() => updateMark(null)}>Clear selected time</button>
        <button type="button" disabled={busy || !intervalReady}
          onClick={playInterval}>Preview interval</button>
        <button type="button" className="recording-track" disabled={busy || !intervalReady} onClick={track}>
          {busy ? 'Tracking…' : 'Track'}
        </button>
      </div>
      {(intervalError || mediaError) && <p className="annotation-validation" role="status">{intervalError || mediaError}</p>}
      {trackingStatus && <p role="status">{trackingStatus}</p>}
    </section>
    {result?.letter === letter && <>
      <TrackedIntervalPreview url={url} result={result} />
      {duration !== null && <RecordingDraftFiles recording={recording} result={result} duration={duration}
        recordingId={recordingId} setRecordingId={setRecordingId} />}
    </>}
  </>
}

export default function RecordingPreparation({ demoGuard }) {
  const [section, setSection] = useState('recordings')
  const [rotation, setRotation] = useState(0)
  // Keep the demo wheel mounted during a drag. Only its recording library
  // changes with the selected letter, independently of the Recordings wheel.
  const [demoRotation, setDemoRotation] = useState(0)
  // Preview the wheel during a drag, but leave the editor mounted until
  // the user releases it and resolves any unsaved changes.
  const [dragRotation, setDragRotation] = useState(null)
  const wheelRotation = dragRotation ?? demoRotation
  function leaveDemo(action) {
    if (demoGuard.current) demoGuard.current(action)
    else action()
  }
  function commitLetter(next) {
    setDragRotation(null)
    if ((Math.round(next / step) - Math.round(demoRotation / step)) % 26) leaveDemo(() => setDemoRotation(next))
    else setDemoRotation(next)
  }
  const demoIndex = ((-Math.round(demoRotation / step) % 26) + 26) % 26
  const [recording, setRecording] = useState(null)
  const [opening, setOpening] = useState(false)
  const [openMessage, setOpenMessage] = useState('')
  const filePicker = useRef(null)
  const selectedIndex = ((-Math.round(rotation / step) % 26) + 26) % 26

  // Object URLs let the browser play the local file and are released after replacement.
  useEffect(() => {
    if (recording) return () => URL.revokeObjectURL(recording.url)
  }, [recording])

  // Opening one folder restores the video, selected letter, interval and existing track together.
  async function openRecording() {
    setOpening(true)
    setOpenMessage('')
    try {
      const folder = await window.showDirectoryPicker({ id: 'asl-open-draft', mode: 'read' })
      const opened = await openDraft(folder)
      setRotation(-alphabet.indexOf(opened.result.letter) * step)
      setRecording({ file: opened.file, recordingId: opened.recordingId, openedResult: opened.result,
        url: URL.createObjectURL(opened.file) })
    } catch (error) {
      if (error.name !== 'AbortError') setOpenMessage(`Could not open draft: ${error.message}`)
    } finally {
      setOpening(false)
    }
  }

  return <main className="homepage data-page">
    <h1>Data preparation</h1>
    <div className="recording-file-tabs annotation-panel" role="group" aria-label="Data preparation sections">
      <button type="button" aria-pressed={section === 'recordings'} onClick={() => leaveDemo(() => setSection('recordings'))}>Recordings</button>
      <button type="button" aria-pressed={section === 'demos'} onClick={() => setSection('demos')}>Demonstrations</button>
    </div>
    {section === 'recordings' && <div className="data-controls recording-setup">
      <LetterWheel rotation={rotation} setRotation={setRotation} selectedIndex={selectedIndex} />
      <div className="data-actions recording-upload">
        <button type="button" disabled={opening} onClick={() => filePicker.current.click()}>Upload recording</button>
        <button type="button" disabled={opening || typeof window.showDirectoryPicker !== 'function'}
          onClick={openRecording} title="Choose the recording ID folder">Open draft</button>
        <input hidden ref={filePicker} type="file" accept="video/*" onChange={event => {
          const file = event.target.files[0]
          if (file) {
            setOpenMessage('')
            setRecording({ file, url: URL.createObjectURL(file) })
          }
          event.target.value = ''
        }} />
        {recording && <span className="recording-file-name">{recording.file.name}</span>}
      </div>
    </div>}
    {section === 'recordings' && openMessage && <p role="status">{openMessage}</p>}
    {section === 'demos' && <section className="demo-preparation" aria-label="Demo preparation">
      <LetterWheel rotation={wheelRotation} setRotation={setDragRotation} commit={commitLetter}
        selectedIndex={((-Math.round(wheelRotation / step) % 26) + 26) % 26} />
      <DemonstrationPreparation demoGuard={demoGuard} key={demoIndex} letter={alphabet[demoIndex]} />
    </section>}
    {recording && <div hidden={section !== 'recordings'}>
      <RecordingPreview key={recording.url} recording={recording} letter={alphabet[selectedIndex]} />
    </div>}
  </main>
}
