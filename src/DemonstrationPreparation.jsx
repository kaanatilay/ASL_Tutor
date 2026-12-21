import FingerControls from './FingerControls.jsx'
import HandSelector from './HandSelector.jsx'
import { DemoFiles } from './FileTree.jsx'
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { adjustAnimation } from './demoAdjustments.js'
import AnimatedDemo from './AnimatedDemo.jsx'
import DemoPlayer from './DemoPlayer.jsx'
import request from './demonstrationRequest.js'
import './DemonstrationPreparation.css'

const digits = ['Index', 'Middle', 'Ring', 'Pinky']
const thumbModes = {
  alongside: 'Alongside index', diagonal: 'Across palm', outside: 'Outside fist',
  under: 'Under fingers', spread: 'Extended sideways', openCurve: 'Open',
  contact: 'Fingertip contact',
}

// Keep mutually exclusive paths together. Selecting a new placement drops
// unrelated settings, while resetting just the thumb leaves other edits intact.
function ThumbControls({ draft, thumb, change }) {
  const source = draft.relationships
  const mode = thumb?.mode ?? source.mode
  const count = thumb?.covering ?? (source.covering || 2)
  const contact = thumb?.contact ?? (source.mode === 'contact' ? 'middle' : source.nearest)
  const defaultExposure = !thumb?.mode && draft.animation.exit
    ? Math.round(draft.animation.exit.amount * 100) : count === 3 ? 76 : 80
  const exposure = thumb?.exposure == null ? defaultExposure : Math.round(thumb.exposure * 100)
  function place(next) {
    if (next === 'under') change({ mode: next, covering: count })
    else if (next === 'contact') change({ mode: next, contact })
    else change(next ? { mode: next } : undefined)
  }

  return <div className="thumb-adjustments">
    <div className="adjustment-title">
      <h3>Thumb {thumb && <small>Manual</small>}</h3>
      <button type="button" disabled={!thumb} onClick={() => change(undefined)}>Reset thumb</button>
    </div>
    <div className="thumb-fields">
      <label>Placement
        <select aria-label="Thumb placement" value={thumb?.mode ?? ''} onChange={e => place(e.target.value)}>
          <option value="">Auto · {thumbModes[source.mode] ?? 'Measured'}</option>
          {Object.entries(thumbModes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      {mode === 'under' ? <label>Exit between
        <select aria-label="Thumb exit" value={count}
          onChange={e => change({ mode: 'under', covering: Number(e.target.value) })}>
          {digits.slice(1).map((name, i) => <option key={name} value={i + 1}>{digits[i]} and {name}</option>)}
        </select>
      </label> : <label>Fingertip contact
        <select aria-label="Fingertip contact" value={mode === 'contact' ? contact : ''}
          onChange={e => change(e.target.value ? { mode: 'contact', contact: e.target.value } : { mode: 'openCurve' })}>
          <option value="">None</option>
          {digits.map(name => <option key={name} value={name.toLowerCase()}>{name}</option>)}
        </select>
      </label>}
    </div>
    {mode === 'under' && <div className="tip-exposure">
      <label htmlFor="thumb-exposure">Tip exposure</label>
      <input id="thumb-exposure" type="range" min="0" max="100" value={exposure} onChange={e =>
        change({ ...thumb, exposure: e.target.valueAsNumber / 100 })} />
      <output htmlFor="thumb-exposure">{exposure}%</output>
      <button type="button" disabled={thumb?.exposure == null} onClick={() =>
        change(thumb.mode ? { mode: 'under', covering: count } : undefined)}>Default · {defaultExposure}%</button>
    </div>}
    {thumb && <p>{mode === 'under' ? 'The exit sets the covering fingers. Exposure adjusts the final reach through the gap.'
      : mode === 'contact' ? 'Contact curves the selected finger toward the thumb.' : 'This replaces the automatic thumb path.'}
      {' '}Manual finger settings take priority.</p>}
  </div>
}

// A centered slider preserves the current pose. Each reset clears only its
// own adjustment, leaving manual fingers, thumb settings and rotation alone.
function FingerSlider({ name, label, low, high, edits, onEdit }) {
  const value = edits[name] ?? 0
  const id = 'demo-' + name
  return <div className="finger-slider">
    <label htmlFor={id}>{label}</label>
    <output htmlFor={id}>{value ? `${value > 0 ? '+' : ''}${value}%` : 'Auto'}</output>
    <button type="button" disabled={!value} aria-label={'Reset ' + label.toLowerCase()}
      onClick={() => onEdit({ ...edits, [name]: 0 })}>Reset</button>
    <input id={id} type="range" min="-100" max="100" step="1" value={value}
      aria-valuetext={value ? `${Math.abs(value)}% toward ${value < 0 ? low : high}` : 'Auto'}
      onChange={event => onEdit({ ...edits, [name]: event.target.valueAsNumber })} />
    <div><span>{low}</span><span>{high}</span></div>
  </div>
}

// Translate generator modes into reviewable placement suggestions. Keep the
// observed finger states separate from the pose chosen by the generator.
function Relationships({ draft, edits, onEdit }) {
  // Keep selection out of the saved pose so browsing never creates edits.
  const [part, setPart] = useState(0)
  const { mode, states, covering, nearest } = draft.relationships
  const placement = {
    alongside: 'Alongside the index finger',
    diagonal: 'Diagonally across the palm',
    outside: 'Outside the closed fingers',
    openCurve: 'Opposite the curved fingers',
    contact: 'Toward the middle fingertip',
    spread: 'Extended sideways',
    measured: 'As measured in the recording',
    under: `Under ${covering} fingers, between ${digits[covering - 1]} and ${digits[covering]}`,
  }
  const autoAngle = Math.round(draft.animation.yawRad * 180 / Math.PI)
  const manualPalm = edits.yawDeg != null
  const manualDigits = digits.map((_, i) => Boolean(edits.fingers?.[i] || edits.precision?.[i]))
  const manualFingers = Boolean(manualDigits.some(Boolean) || edits.spacing || edits.closure)
  // Show the coordinated target when placement also changed a finger.
  function autoState(index) {
    if (edits.thumb?.mode === 'under') return index < edits.thumb.covering ? 'covering' : 'lowered'
    if (edits.thumb?.contact === digits[index].toLowerCase()) return 'curved'
    return states[index]
  }
  // Only store overrides. Auto always returns to this recording's original
  // target, even when its measured state differs from a manual preset.
  // A different preset starts fresh for this finger only. Cleaning up
  // neutral offsets also clears the marker without changing other fingers.
  function precisionWith(index, values) {
    const items = digits.map((_, i) => edits.precision?.[i] ?? null)
    const active = Object.entries(values).filter(([, value]) => value != null && value !== 0)
    items[index] = active.length ? Object.fromEntries(active) : null
    return items.some(Boolean) ? items : undefined
  }
  function setFinger(index, state) {
    const fingers = [...(edits.fingers ?? [])]
    fingers[index] = state || null
    onEdit({ ...edits, fingers, precision: precisionWith(index, {}) })
  }
  return <section className="demo-evidence" aria-label="Gesture adjustments">
    <div className="adjustment-title">
      <h3>Gesture adjustments</h3>
      <button type="button" disabled={!manualFingers && !manualPalm && !edits.thumb} onClick={() => onEdit({})}>Reset to Auto</button>
    </div>
    <p>Edits pause the animation at the target pose. Press Play to check the motion.</p>
    <div className="part-editor">
      <HandSelector selected={part} onSelect={setPart}
        manual={[...manualDigits, Boolean(edits.thumb), manualPalm]} />
      <div className="part-settings">
        {part < digits.length ? <>
          <div className="adjustment-title">
            <h3>{digits[part]} finger {manualDigits[part] && <small>Manual</small>}</h3>
            <button type="button" disabled={!manualDigits[part]} onClick={() => setFinger(part, null)}>
              Reset {digits[part].toLowerCase()} finger
            </button>
          </div>
          <label className="part-pose">Pose
            <select aria-label={digits[part] + ' finger'} value={edits.fingers?.[part] ?? ''}
              onChange={e => setFinger(part, e.target.value)}>
              <option value="">Auto · {autoState(part)}</option>
              <option value="extended">Extended</option>
              <option value="curved">Curved</option>
              <option value="folded">Folded</option>
            </select>
          </label>
          <FingerControls draft={draft} edits={edits} index={part}
            onChange={values => onEdit({ ...edits, precision: precisionWith(part, values) })} />
        </> : part === 4 ?
          <ThumbControls draft={draft} thumb={edits.thumb} change={thumb => onEdit({ ...edits, thumb })} />
          : <div className="palm-adjustment">
            <label htmlFor="demo-palm">Palm rotation {manualPalm && <small>Manual</small>}</label>
            <input id="demo-palm" type="range" min="-180" max="180" step="1" value={edits.yawDeg ?? autoAngle}
              onChange={event => onEdit({ ...edits, yawDeg: event.target.valueAsNumber })} />
            <output htmlFor="demo-palm">{edits.yawDeg ?? autoAngle}°</output>
            <button type="button" disabled={!manualPalm} onClick={() => onEdit({ ...edits, yawDeg: null })}>
              Auto · {autoAngle}°
            </button>
          </div>}
        <p className="part-hint">Select a region on the hand or use the menu. Dots mark manual adjustments.</p>
      </div>
    </div>
    <h3>All fingers</h3>
    <div className="finger-sliders">
      <FingerSlider name="spacing" label="Finger spacing" low="Together" high="Spread" edits={edits} onEdit={onEdit} />
      <FingerSlider name="closure" label="Closure strength" low="Relaxed" high="Tight" edits={edits} onEdit={onEdit} />
    </div>
    <p>Closure affects bent fingers. Manual finger adjustments can break automatic fingertip contact.</p>
    <h3>Detected relationships</h3>
    <dl>
      <div><dt>Closest to thumb</dt><dd>{nearest}</dd></div>
      <div><dt>Suggested thumb position</dt><dd>{placement[mode]}</dd></div>
    </dl>
    {(draft.review.length > 0 || manualFingers || edits.thumb) && <div className="demo-review-notes">
      <strong>Check during review</strong>
      <ul>{!edits.thumb && draft.review.map(note => <li key={note}>{note}</li>)}
        {(manualFingers || edits.thumb) && <li>Check the full motion for gaps or overlapping fingers.</li>}
      </ul>
    </div>}
  </section>
}

// Keep the last disk snapshot separate from the editable preview. Loading
// uses the exact saved animation until a control changes.
function Preview({ take, onTake, library, letter, reload, demoGuard }) {
  const [history, setHistory] = useState({ versions: library.versions, nextVersion: library.nextVersion })
  const [approved, setApproved] = useState(library.approved)
  const [review, setReview] = useState(null)
  const approvalDialog = useRef(null)
  const [saved, setSaved] = useState(library.saved)
  // Each letter mounts a fresh editor. Start from the saved snapshot so
  // opening it neither regenerates the pose nor marks it as edited.
  const [work, setWork] = useState(library.saved ?? null)
  const [saving, setSaving] = useState(false)
  const [pending, setPending] = useState(null)
  const dialog = useRef(null)
  const draft = work?.draft
  const edits = work?.edits
  const dirty = !!work && work !== saved
  // The recording hash also covers the video bytes. Tracking measurements
  // alone cannot detect a replacement clip with the same annotation.
  const stale = draft && (draft.source.revision !== take?.sourceRevision ||
    (work.recordingRevision && work.recordingRevision !== take?.revision))
  const animation = useMemo(() => work && (work.animation ??
    adjustAnimation(draft.animation, edits, draft.relationships)), [draft, edits, work])
  const [error, setError] = useState('')
  const [generating, setGenerating] = useState(false)
  useEffect(() => {
    if (!generating) return
    const controller = new AbortController()
    request({ letter, id: take.id, revision: take.revision, generate: '1' }, controller.signal)
      .then(value => { if (!controller.signal.aborted) setWork({ draft: value, edits: {} }) })
      .catch(err => { if (!controller.signal.aborted) setError(err.message) })
      .finally(() => { if (!controller.signal.aborted) setGenerating(false) })
    return () => controller.abort()
  }, [generating, letter, take])

  const busy = saving || generating
  const current = approved && approved.revision === saved?.revision
  const canApprove = saved && work === saved && !current && !busy && !stale && !library.approvalError
  const canSave = dirty && !busy && !stale && !library.draftError

  // Keep the same destination visible in the editor and confirmation dialogs.
  const files = { letter, saved, approved, ...history, draftError: library.draftError,
    approvalError: library.approvalError, savingDraft: dirty && !library.draftError && !stale,
    approving: saved && work === saved && !current && !stale && !library.approvalError }

  // The wheel and parent tabs share the same decision as local navigation.
  // A browser refresh can only use the browser's own leave-page warning.
  useImperativeHandle(demoGuard, () => dirty || saving
    ? action => { if (!busy) setPending(() => action) }
    : null, [dirty, saving, busy])
  useLayoutEffect(() => {
    if (!dirty && !saving) return
    function warn(event) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      window.removeEventListener('beforeunload', warn)
    }
  }, [dirty, saving])
  useLayoutEffect(() => {
    if (pending) dialog.current.showModal()
  }, [pending])

  // Keep playback in a separate read-only viewer so closing it leaves the
  // editor and any unsaved adjustments exactly as they were.
  useLayoutEffect(() => {
    if (review) approvalDialog.current.showModal()
  }, [review])

  async function approve() {
    setReview(null)
    setSaving(true)
    setError('')
    try {
      const record = await request({ letter, id: take.id, approveDraft: saved.revision,
        previous: approved?.revision ?? '', nextVersion: history.nextVersion }, undefined, 'POST')
      setApproved(record)
      setHistory({ versions: [...history.versions, 'v' + String(record.version).padStart(3, '0') + '.json'],
        nextVersion: record.version + 1 })
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  function guard(action) {
    if (dirty) setPending(() => action)
    else action(saved)
  }
  function proceed(action, record) {
    setPending(null)
    action(record)
  }
  function choose(id) {
    guard(() => { setError(''); setWork(null); onTake(id) })
  }
  function load(record) {
    setError('')
    onTake(record.draft.source.recordingId)
    setWork(record)
  }
  function restore(record) {
    if (record) load(record)
    else setWork(null)
  }

  // Resume navigation only after the server confirms the exact preview.
  async function save(action) {
    setSaving(true)
    setError('')
    try {
      const record = await request({ letter, id: take.id, revision: take.revision, draft: '1' },
        undefined, 'POST', { expected: saved?.revision ?? null, edits, original: draft, preview: animation })
      setSaved(record)
      setWork(record)
      if (action) proceed(action, record)
    } catch (err) {
      setPending(null)
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return <>
    <div className="demo-setup">
      <h2>Demo preparation · {letter}</h2>
      <label>Reference recording
        <select disabled={busy || !library.takes.length} value={take?.id ?? ''} onChange={e => choose(e.target.value)}>
          {!take && <option value="">{library.takes.length ? 'Missing reference' : 'No recordings'}</option>}
          {library.takes.map(item => <option key={item.id} value={item.id}>
            {item.id}{item.id === library.recommended ? ' · Recommended' : item.reason ? ' · Needs attention' : ''}
          </option>)}
        </select>
      </label>
      <button type="button" className="demo-create" disabled={!take || !!take.reason || busy}
        onClick={() => guard(() => { setError(''); setGenerating(true) })}>
        {generating ? 'Creating…' : draft ? 'Recreate demo' : 'Create demo'}
      </button>
      <button type="button" disabled={busy} onClick={() => guard(reload)}>Reload references</button>
      <button type="button" className="demo-create" disabled={!canSave} onClick={() => save()}>Save draft</button>
      <button type="button" disabled={busy || !saved || work === saved} onClick={() => guard(load)}>Load draft</button>
      <button type="button" disabled={busy || !dirty} onClick={() => setPending(() => restore)}>Discard changes</button>
      <p role="status">{saving ? 'Saving…' : dirty ? 'Unsaved changes' : work ? 'Saved draft loaded' :
        saved ? 'Local draft available' : 'No saved draft'}
        {saved && ' · ' + saved.draft.source.recordingId + ' · ' + new Date(saved.updatedAt).toLocaleString()}</p>
      {saved && dirty && <p>Saving replaces the local draft for {letter}.</p>}
      <div className="approval-row">
        <span role="status">{library.approvalError || (approved
          ? 'Approved demo · Version ' + approved.version : 'No approved demo yet')}</span>
        {approved && <button disabled={busy} onClick={() => setReview('preview')}>Preview approved demo</button>}
        <button className="demo-create" disabled={!canApprove}
          onClick={() => approved ? setReview('replace') : approve()}>Approve demo</button>
        {dirty && <small>Save the draft before approving.</small>}
        {current && work === saved && <small>This draft is approved.</small>}
      </div>
      <DemoFiles {...files} />
      {library.draftError && <p role="alert">{library.draftError}</p>}
      {stale && <p role="alert">Reference missing or changed. Showing the saved motion only. Choose a current reference to recreate it.</p>}
    </div>
    {review && <dialog ref={approvalDialog} className={'demo-confirm approval-' + review}
      aria-label="Demo approval" onCancel={() => setReview(null)}>
      {review === 'preview' ? <>
        <h2>Approved {letter} · Version {approved.version}</h2>
        <AnimatedDemo letter={letter} hand="Right" definition={approved.animation} />
        <button onClick={() => setReview(null)}>Close preview</button>
      </> : <>
        <h2>Replace the approved demo for {letter}?</h2>
        <p>Version {approved.version} will remain in the local history. The saved draft will become the active version.</p>
        <DemoFiles {...files} expanded />
        <button onClick={() => setReview(null)}>Cancel</button>
        <button onClick={approve}>Replace approved demo</button>
      </>}
    </dialog>}
    {pending && <dialog className="demo-confirm" ref={dialog} onCancel={() => setPending(null)} aria-label="Unsaved demo changes">
      <h2>Save changes to {letter}?</h2>
      <p>{saved ? 'Saving replaces the existing draft. Discard keeps the previous save.' : 'Discarding loses this preview.'}</p>
      <DemoFiles {...files} expanded />
      <button disabled={!canSave} onClick={() => save(pending)}>Save draft</button>
      <button disabled={saving} onClick={() => proceed(pending, saved)}>Discard</button>
      <button disabled={saving} onClick={() => setPending(null)}>Cancel</button>
    </dialog>}
    {!take && !work && <p role="status">No recordings for {letter}. Prepare a reference in Recordings first.</p>}
    {take?.reason && <p role="status">{take.reason}</p>}
    {error && <p role="alert">{error}</p>}
    {(take?.result || work) && <div className="demo-pair">
      {take?.result && !stale ? <section className="demo-reference">
        <div className="viewer-heading"><h2>Reference video</h2><span>{take.id}</span></div>
        {take.sampleCount && <p>{take.sampleCount} usable frames near the target · {take.deviation.toFixed(1)}° maximum palm deviation</p>}
        <DemoPlayer draft={take} sourceOnly />
      </section> : <div className="demo-placeholder">Original reference unavailable</div>}
      {draft ? <AnimatedDemo letter={letter} hand="Right" definition={animation} /> :
        <div className="demo-placeholder" role="status">
          <h3>3D preview</h3>
          <p>{generating ? 'Generating motion…' : take.reason ? 'Choose a usable recording.' :
            'Select Create demo to preview the generated hand here.'}</p>
        </div>}
    </div>}
    {draft && !stale && <fieldset className="demo-controls" disabled={busy}>
      <Relationships draft={draft} edits={edits} onEdit={next => setWork({ draft, edits: next })} />
    </fieldset>}
  </>
}

// The server checks each take against its saved source before recommending
// one. Only fetch the video bytes for the user's current selection.
export default function DemonstrationPreparation({ letter, demoGuard }) {
  const [library, setLibrary] = useState(null)
  const [selected, setSelected] = useState('')
  const [message, setMessage] = useState('')
  const [refresh, setRefresh] = useState(0)
  function reload() {
    setMessage('')
    setSelected('')
    setLibrary(null)
    setRefresh(value => value + 1)
  }
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const controller = new AbortController()
    request({ letter, prepare: '1' }, controller.signal).then(value => {
      if (controller.signal.aborted) return
      // A saved pose belongs to its original take, even if another now ranks first.
      setSelected(value.saved?.draft.source.recordingId ?? '')
      setLibrary(value)
    }).catch(error => { if (!controller.signal.aborted) setMessage(error.message) })
    return () => controller.abort()
  }, [letter, refresh])
  const take = selected ? library.takes.find(item => item.id === selected) :
    library?.takes.find(item => item.id === library.recommended) ?? library?.takes[0]
  return <>
    {!import.meta.env.DEV && <p>Start the local development server to prepare demonstrations.</p>}
    {import.meta.env.DEV && !library && !message && <p role="status">Checking recordings for {letter}…</p>}
    {message && <p role="alert">{message} <button onClick={reload}>Retry</button></p>}
    {library && <Preview demoGuard={demoGuard} take={take} library={library} onTake={setSelected}
      letter={letter} reload={reload} />}
  </>
}
