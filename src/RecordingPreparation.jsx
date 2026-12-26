import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState } from 'react'
import { trackInterval } from './intervalTracking.js'
import { trackSourceInterval } from './sourceTracking.js'
import { extractionPlan, inspectSource, sourceMethod, fixedMethod } from './extraction.js'
import { readReference, readSelectedFolder, recordingIds } from './recordingLibrary.js'
import RecordingDraftFiles from './RecordingDraftFiles.jsx'
import DemonstrationPreparation from './DemonstrationPreparation.jsx'
import TrackedIntervalPreview from './TrackedIntervalPreview.jsx'
import MotionMarks, { MarkCard } from './MotionMarks.jsx'
import RecordingPlayback from './RecordingPlayback.jsx'
import { useRecordingPlayback } from './useRecordingPlayback.js'
import SourceDiagnostics from './SourceDiagnostics.jsx'
import { dimensions } from './videoDiagnostics.js'
import { motionError } from './motionMarks.js'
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

function RecordingPreview({ recording, letter, changed, saved, saving }) {
  const { url, openedResult } = recording
  const videoRef = useRef(null)
  const job = useRef(null)
  const [duration, setDuration] = useState(null)
  const [resolution, setResolution] = useState('')
  const [active, setActive] = useState('start')
  // Share clip boundaries but keep independent target times across mode switches.
  const defaultMotion = letter === 'J' || letter === 'Z'
  const [motion, setMotion] = useState(openedResult ? Boolean(openedResult.targets) : defaultMotion)
  const [targets, setTargets] = useState(openedResult?.targets ?? [null])
  const [choice, setChoice] = useState('auto')
  const [support, setSupport] = useState(null)
  const plan = extractionPlan(motion ? choice : 'fixed', support)
  useEffect(() => {
    if (!motion || support) return
    let current = true
    inspectSource(recording.file).then(value => { if (current) setSupport(value) })
    return () => { current = false }
  }, [recording.file, motion, support])
  const onTarget = typeof active === 'number'
  const [marks, setMarks] = useState(() => openedResult
    ? { start: openedResult.start, end: openedResult.end, pose: openedResult.pose }
    : { start: null, end: null, pose: null })
  // Motion slots use numeric indices. Static poses and boundaries use named marks.
  const selectedTime = onTarget ? targets[active] : marks[active]
  const [mediaError, setMediaError] = useState('')
  const [result, setResult] = useState(openedResult ?? null)
  // Switching gesture types must never overwrite the other mode's draft.
  const mode = motion ? 'motion' : 'static'
  const [ids, setIds] = useState(() => ({ [mode]: recording.recordingId }))
  const [busy, setBusy] = useState(false)
  // Keep the annotation stable while its save request is in flight.
  const [writing, setWriting] = useState(false)
  function savingState(value) {
    setWriting(value)
    saving(value)
  }
  const playback = useRecordingPlayback(videoRef, busy, setMediaError)
  const navigating = playback.stepping || busy
  const [trackingStatus, setTrackingStatus] = useState('')
  const [previousLetter, setPreviousLetter] = useState(letter)
  const { start, end, pose } = marks
  const timeline = [{ id: 'start', label: 'Start', time: start },
    ...targets.map((time, id) => ({ id, label: `Target ${id + 1}`, time })),
    { id: 'end', label: 'End', time: end }]
  const intervalError = start !== null && end !== null && start >= end
    ? 'End must be after start.'
    : motion ? motionError(start, targets, end)
    : pose !== null && ((start !== null && pose < start) || (end !== null && pose >= end))
      ? 'Target pose must be at or after start and before end.' : ''
  const intervalReady = duration !== null && start !== null && end !== null && !intervalError
  const activeIndex = fields.findIndex(([id]) => id === active)

  // Clear results even if the user returns to the previous letter later.
  if (previousLetter !== letter) {
    setPreviousLetter(letter)
    setMotion(defaultMotion)
    setActive('start')
    setResult(null)
    setTrackingStatus('')
  }

  // Changing letters or leaving this recording cancels the outstanding work.
  useEffect(() => () => job.current?.abort(), [letter])

  // Changing mode, boundaries or a static pose requires a new track.
  function resetPreview() {
    changed()
    setResult(null)
    setTrackingStatus('')
  }

  // Motion slots label an already tracked interval. Retain the original
  // samples and extraction method even while repairing out-of-order marks.
  function updateTargets(updated) {
    changed()
    setTargets(updated)
    setResult(previous => previous?.targets ? { ...previous, targets: updated } : previous)
    setTrackingStatus('')
  }

  function updateMark(value) {
    if (onTarget) return updateTargets(targets.with(active, value))
    resetPreview()
    setMarks(previous => ({ ...previous, [active]: value }))
  }

  // Insert at the chosen gap or remove the selection. Move keyboard focus
  // to the selected card after React has laid out the updated sequence.
  const panel = useRef(null)
  function editTargets(index, remove = false) {
    const updated = remove ? targets.toSpliced(index, 1) : targets.toSpliced(index, 0, null)
    updateTargets(updated)
    setActive(Math.min(index, updated.length - 1))
    requestAnimationFrame(() => panel.current?.querySelector('.motion-card[aria-pressed="true"]')?.focus())
  }

  // Use the current playhead for the active field and stop any interval preview.
  function setMark() {
    const video = videoRef.current
    playback.pause()
    updateMark(video.currentTime)
  }

  function playInterval() {
    playback.jump(start)
    playback.play(playback.speed, end)
  }

  // Publish only a finished run for the exact annotation selected at the start.
  async function track() {
    if (!intervalReady || job.current || !plan.method) return
    const controller = new AbortController()
    const video = videoRef.current
    const originalTime = video.currentTime
    job.current = controller
    playback.pause()
    setBusy(true)
    setTrackingStatus('Loading hand tracker…')
    try {
      const progress = percent => setTrackingStatus(`Tracking interval: ${percent}%`)
      const args = [start * 1000, end * 1000, controller.signal, progress]
      let frames, extraction
      if (plan.method === sourceMethod) {
        const run = await trackSourceInterval(recording.file, ...args)
        frames = run.frames
        extraction = { method: run.method, timing: 'source', codec: run.codec, includesPriorFrame: run.includesPriorFrame }
      } else {
        frames = await trackInterval(video, ...args)
        extraction = { method: fixedMethod, timing: 'fixed' }
      }
      controller.signal.throwIfAborted()
      changed()
      setResult({ letter, start, end, pose: motion ? null : pose, frames, ...(motion ? { targets, extraction } : {}) })
      setTrackingStatus(motion && choice === 'auto' && support?.reason ? 'Used fixed 20 Hz. ' + support.reason : '')
    } catch (error) {
      setTrackingStatus(controller.signal.aborted ? 'Tracking cancelled.' : `Tracking failed: ${error.message}`)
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
    <div className="annotation-panel gesture-mode" role="group" aria-label="Gesture type" inert={writing}>
      <strong>Gesture type</strong>
      {[false, true].map(value => <button type="button" key={String(value)} disabled={busy}
        aria-pressed={motion === value} onClick={() => {
          if (value === motion) return
          resetPreview()
          setMotion(value)
          setActive('start')
        }}>{value ? 'Motion' : 'Static'}</button>)}
      {motion && <span>{result?.targets
        ? 'Target edits reuse this track. Changing Start or End requires tracking again.'
        : 'Track the interval to review targets before saving. Unset targets are allowed.'}</span>}
    </div>
    <div className="inspection-stage">
      <video ref={videoRef} src={url} aria-label="Recording preview" controls={!busy} playsInline preload="metadata"
        onKeyDown={playback.keys}
        onLoadedMetadata={event => {
          const seconds = event.currentTarget.duration
          setResolution(dimensions(event.currentTarget))
          if (Number.isFinite(seconds) && seconds > 0) setDuration(seconds)
          else setMediaError('Choose a video with a known duration.')
        }}
        onError={() => { setDuration(null); setMediaError('This video could not be opened.') }} />
    </div>
    <RecordingPlayback playback={playback} duration={duration} busy={busy} />
    <SourceDiagnostics recording={recording} duration={duration} resolution={resolution}
      choice={choice} setChoice={setChoice} support={support} plan={plan}
      start={start} end={end} targets={motion ? targets : undefined} busy={busy} />
    <section ref={panel} className="annotation-panel" aria-label="Recording interval" inert={writing}>
      {motion ? <MotionMarks marks={timeline} active={active} select={setActive}
        insert={editTargets} busy={navigating} jump={playback.jump} /> :
      <div className="recording-marks" role="group" aria-label="Time to adjust">
        {fields.map(([id, label], index) => <MarkCard key={id} label={label} time={marks[id]}
          reached={index <= activeIndex} selected={active === id} select={() => setActive(id)}
          jump={playback.jump} busy={navigating} />)}
      </div>}
      <div className="data-actions recording-interval-actions">
        <button type="button" disabled={navigating || duration === null} onClick={setMark}>Use current video time</button>
        <button type="button" disabled={busy || selectedTime === null}
          onClick={() => updateMark(null)}>Clear selected time</button>
        {motion && <button type="button" disabled={busy || !onTarget || targets.length === 1}
          onClick={() => editTargets(active, true)}>Remove target</button>}
        <button type="button" disabled={navigating || duration === null || !Number.isFinite(selectedTime)}
          onClick={() => playback.jump(selectedTime)}>Jump to pose</button>
        <button type="button" disabled={navigating || !intervalReady}
          onClick={playInterval}>Preview interval</button>
        {busy && <button type="button" onClick={() => job.current?.abort()}>Cancel tracking</button>}
        <button type="button" className="recording-track" disabled={navigating || !intervalReady || !plan.method} onClick={track}>
          {busy ? 'Tracking…' : 'Track'}
        </button>
      </div>
      {(intervalError || mediaError) && <p className="annotation-validation" role="status">{intervalError || mediaError}</p>}
      {trackingStatus && <p role="status">{trackingStatus}</p>}
    </section>
    {!busy && !intervalError && result?.letter === letter && <>
      <TrackedIntervalPreview url={url} result={result} />
      {/* Reset the prior save confirmation when the annotation changes. */}
      {duration !== null && <RecordingDraftFiles key={JSON.stringify(result.targets)} recording={recording} result={result} duration={duration}
        recordingId={ids[mode]} savingState={savingState} changed={changed} setRecordingId={id => {
          setIds(previous => ({ ...previous, [mode]: id }))
          saved(id, result)
        }} />}
    </>}
  </>
}

export default function RecordingPreparation({ demoGuard, recordingGuard }) {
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
  const folderPicker = useRef(null)
  const [drag, setDrag] = useState(null)
  const [references, setReferences] = useState([])
  const [current, setCurrent] = useState('')
  const [summary, setSummary] = useState(null)
  const request = useRef(null)
  const dirty = useRef(false)
  const saving = useRef(false)
  const dialog = useRef(null)
  const pending = useRef(null)
  const indexOf = angle => ((-Math.round(angle / step) % 26) + 26) % 26
  const letter = alphabet[indexOf(rotation)]
  const position = references.indexOf(current)

  // Protect edits before replacing the clip, including leaving for Practice.
  function guard(action) {
    if (saving.current) return setOpenMessage('Wait for the draft to finish saving.')
    if (!dirty.current) return action()
    pending.current = action
    dialog.current.showModal()
  }
  useImperativeHandle(recordingGuard, () => guard)

  // Apply the file and its marks together. Remember only the ID for this tab.
  function remember(id, result) {
    dirty.current = false
    setCurrent(id)
    setSummary(result)
    if (id) {
      setReferences(list => list.includes(id) ? list : [...list, id])
      try { sessionStorage.setItem('asl-reference-' + result.letter, id) } catch { /* optional preference */ }
    }
  }
  function display({ file, recordingId, result }) {
    remember(recordingId ?? '', result)
    setRecording({ file, recordingId, openedResult: result, url: URL.createObjectURL(file) })
    setOpenMessage('')
  }

  // A fast wheel turn may finish before an earlier video download. Only
  // the most recent selection may replace the editor or show an error.
  async function load(angle, chosen, external) {
    request.current?.abort()
    const job = new AbortController()
    request.current = job
    const target = alphabet[indexOf(angle)]
    setOpening(true)
    setOpenMessage('')
    if (!external) {
      setRotation(angle)
      setRecording(null)
      setSummary(null)
      setCurrent('')
      dirty.current = false
      if (!chosen) setReferences([])
    }
    try {
      if (external) {
        const opened = await readSelectedFolder(external)
        const list = await recordingIds(opened.result.letter, job.signal).catch(() => [])
        if (job.signal.aborted) return
        setRotation(-alphabet.indexOf(opened.result.letter) * step)
        setReferences(list)
        display(opened)
        return
      }
      const list = chosen ? references : await recordingIds(target, job.signal)
      if (job.signal.aborted) return
      setReferences(list)
      if (!list.length) return
      let last
      try { last = sessionStorage.getItem('asl-reference-' + target) } catch { /* optional preference */ }
      const id = chosen || (list.includes(last) ? last : list.at(-1))
      const opened = await readReference(target, id, job.signal)
      if (!job.signal.aborted) display(opened)
    } catch (error) {
      if (!job.signal.aborted) setOpenMessage('Could not open draft: ' + error.message)
    } finally {
      if (!job.signal.aborted) setOpening(false)
    }
  }

  // Start only after mounting, and cancel a pending initial selection if
  // the development server remounts the editor.
  const initialLoad = useEffectEvent(() => load(0))
  useEffect(() => {
    const timer = import.meta.env.DEV && setTimeout(initialLoad, 0)
    return () => {
      clearTimeout(timer)
      request.current?.abort()
    }
  }, [])

  function turn(angle) {
    setDrag(null)
    if (indexOf(angle) !== indexOf(rotation)) guard(() => load(angle))
  }
  function browse(offset) {
    const origin = position < 0 && offset < 0 ? 0 : position
    guard(() => load(rotation, references[(origin + offset + references.length) % references.length]))
  }

  // Object URLs let the browser play the local file and are released after replacement.
  useEffect(() => {
    if (recording) return () => URL.revokeObjectURL(recording.url)
  }, [recording])

  return <main className="homepage data-page">
    <dialog ref={dialog} className="annotation-panel draft-dialog" aria-labelledby="discard-title">
      <h2 id="discard-title">Unsaved recording changes</h2>
      <p>Switching will discard your unsaved recording changes.</p>
      <div className="data-actions">
        <button type="button" onClick={() => dialog.current.close()}>Keep editing</button>
        <button type="button" onClick={() => { dialog.current.close(); pending.current?.() }}>Discard and switch</button>
      </div>
    </dialog>
    <h1>Data preparation</h1>
    <div className="recording-file-tabs annotation-panel" role="group" aria-label="Data preparation sections">
      <button type="button" aria-pressed={section === 'recordings'} onClick={() => leaveDemo(() => setSection('recordings'))}>Recordings</button>
      <button type="button" aria-pressed={section === 'demos'} onClick={() => setSection('demos')}>Demonstrations</button>
    </div>
    {section === 'recordings' && <div className="data-controls recording-setup">
      <LetterWheel rotation={drag ?? rotation} setRotation={setDrag} commit={turn} selectedIndex={indexOf(drag ?? rotation)} />
      <div className="reference-browser">
      <strong>Saved recordings · {letter}</strong>
      <div className="reference-nav">
        <button type="button" aria-label="Previous reference" disabled={opening || references.length < 2} onClick={() => browse(-1)}>‹</button>
        <select aria-label="Saved recording" value={current} disabled={opening || !references.length}
          onChange={event => { const id = event.target.value; guard(() => load(rotation, id)) }}>
          {!current && <option value="" disabled>{opening ? 'Loading…' : references.length ? 'Select a recording' : 'No saved recordings'}</option>}
          {references.map(id => <option key={id}>{id}</option>)}
        </select>
        <button type="button" aria-label="Next reference" disabled={opening || references.length < 2} onClick={() => browse(1)}>›</button>
      </div>
      {summary && <p>Reference {position + 1} of {references.length} · {summary.targets ? 'Motion · ' + summary.targets.length + ' targets' : 'Static'} · {(summary.end - summary.start).toFixed(2)} s interval</p>}
      {recording && <span className="recording-file-name">{recording.file.name}</span>}
      <div className="data-actions recording-upload">
        <button type="button" disabled={opening} onClick={() => filePicker.current.click()}>Upload recording</button>
        <button type="button" disabled={opening} onClick={() => {
          setOpenMessage('Choose the rec- folder itself. If the picker returns no files, use Saved recordings above.')
          folderPicker.current.click()
        }}>Open draft</button>
        <input hidden ref={folderPicker} type="file" webkitdirectory="" onChange={event => {
          const files = Array.from(event.target.files)
          event.target.value = ''
          if (files.length) guard(() => load(rotation, null, files))
          else setOpenMessage('No files received. Select a recording from Saved recordings.')
        }} />
        <input hidden ref={filePicker} type="file" accept="video/*" onChange={event => {
          const file = event.target.files[0]
          if (file) guard(() => { display({ file }); dirty.current = true })
          event.target.value = ''
        }} />
      </div>
      </div>
    </div>}
    {section === 'recordings' && openMessage && <p role="status">{openMessage}</p>}
    {section === 'demos' && <section className="demo-preparation" aria-label="Demo preparation">
      <LetterWheel rotation={wheelRotation} setRotation={setDragRotation} commit={commitLetter}
        selectedIndex={((-Math.round(wheelRotation / step) % 26) + 26) % 26} />
      <DemonstrationPreparation demoGuard={demoGuard} key={demoIndex} letter={alphabet[demoIndex]} />
    </section>}
    {recording && <div hidden={section !== 'recordings'}>
      <RecordingPreview key={recording.url} recording={recording} letter={letter}
        changed={() => { dirty.current = true }} saved={remember} saving={value => { saving.current = value }} />
    </div>}
  </main>
}
