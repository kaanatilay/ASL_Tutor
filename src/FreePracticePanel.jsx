import { meter } from './performanceMetrics.js'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { getHandDisplay } from './handPresence.js'
import useRecognitionTest from './useRecognitionTest.js'
import { createLetterDisplay } from './recognitionDisplay.js'
import { createFreeSession, FREE_CONFIRMATION_MS, FREE_MAXIMUM_GAP_MS,
  FREE_MATCH_LIMITS, rankFreeMatches } from './freeRecognition.js'

const minCutoff = .05
const maxCutoff = .40

function MatcherCard({ title, explanation, result }) {
  const blocked = result?.best && (result.closeRace || !result.withinLimit)
  return <article className={blocked ? 'free-matcher-blocked' : undefined}>
    <h3>{title}</h3>
    <p>{explanation} Lower distance means a closer match.</p>
    <dl>
      {[['Best match', result?.best], ['Runner-up', result?.runnerUp]].map(([label, entry]) => <div key={label}>
        <dt>{label}</dt>
        <dd>{entry ? <><strong>{entry.letter}</strong> · {entry.distance.toFixed(3)} <small>{entry.recordingId}</small></> : '—'}</dd>
      </div>)}
    </dl>
    {result?.best && <p>
      Distance limit {result.distanceLimit.toFixed(2)}{!result.withinLimit &&
        <> · <strong>{result.best.letter} is too far ({result.best.distance.toFixed(4)}).</strong></>}
    </p>}
    {result?.runnerUp && <p>
      {result.best.letter} is {(result.relativeGap * 100).toFixed(1)}% closer than {result.runnerUp.letter}.
      {' '}Needs more than {result.minimumRelativeGap * 100}% separation.
      {result.closeRace && <strong> Too close to call.</strong>}
    </p>}
  </article>
}

function explainDecision({ joints, candidate }, elapsed) {
  if (candidate) return elapsed < FREE_CONFIRMATION_MS
    ? `Confirming ${candidate}. ${Math.floor(elapsed)} of ${FREE_CONFIRMATION_MS} ms.` : ''
  if (!joints.best) return 'No compatible match is available.'
  const reasons = []
  if (!joints.withinLimit) reasons.push('best match exceeds the distance cutoff')
  if (joints.closeRace) reasons.push('runner-up is too close')
  return `Normalized joints: ${reasons.join(' and ')}.`
}

function LiveRecognition({ matrices, recognitionRef, record, jointCutoff, overlayTarget }) {
  const [reading, setReading] = useState({ label: 'Show one right hand' })

  useEffect(() => {
    const advance = createFreeSession(samples => {
      const started = import.meta.env.DEV && meter ? performance.now() : 0
      const result = rankFreeMatches(samples, matrices, jointCutoff)
      if (import.meta.env.DEV && meter) meter.match(performance.now() - started, Boolean(result.candidate))
      return result
    })

    // Expiry clears a stale reading if tracking stalls. Only real results can confirm.
    const display = createLetterDisplay()
    let expiry, holdTimer
    function receive(snapshot, now) {
      clearTimeout(expiry)
      clearTimeout(holdTimer)
      const right = getHandDisplay(snapshot, 'Right', now)
      const left = getHandDisplay(snapshot, 'Left', now)
      const { count, state, result, elapsed } = advance(left.live ? null : right.sample, now)
      const { letter, until } = display(state, result?.candidate, now)
      if (count) expiry = setTimeout(() => receive(null, performance.now()), FREE_MAXIMUM_GAP_MS)
      if (import.meta.env.DEV) {
        if (snapshot) meter?.windowSize(count)
        meter?.decision(state)
      }
      // Publish the same decision to the UI and optional test recording.
      function publish(reading) {
        setReading(reading)
        record(now, reading, { state, samples: count, interrupted: state === 'interrupted', held: Boolean(reading.held),
          rightHandConfidence: right.score ?? null })
      }
      if (result) {
        const raw = { ...result, label: result.candidate ?? 'Unsure', reason: explainDecision(result, elapsed) }
        if (until !== null) {
          // Expire between results too, without inventing another tracker update.
          holdTimer = setTimeout(() => setReading(raw), Math.max(0, until - performance.now()))
        }
        const held = Boolean(letter && state !== 'confirmed')
        publish({ ...raw, held, label: letter ?? (result.candidate ? 'Hold briefly' : 'Unsure'),
          reason: held ? 'Showing the last confirmed letter while checking the match.' : raw.reason })
      } else if (state === 'unavailable') {
        publish({ label: 'Unsure', reason: 'The tracked points could not produce all required pose measurements.' })
      } else {
        const reason = left.live ? 'Free Practice uses one right hand only.'
          : state === 'interrupted' ? 'Tracking interrupted. Collecting a fresh window when your right hand is visible.'
            : count ? 'Collecting enough consecutive tracked samples for a comparison.' : ''
        publish({ label: count ? 'Hold briefly' : 'Show one right hand', reason })
      }
    }
    recognitionRef.current = receive
    return () => {
      recognitionRef.current = null
      clearTimeout(expiry)
      clearTimeout(holdTimer)
    }
  }, [recognitionRef, matrices, record, jointCutoff])

  return <>
    <RecognitionResults reading={reading} />
    {overlayTarget && createPortal(<RecognitionOverlay reading={reading} />, overlayTarget)}
  </>
}

// The camera uses the same primary ranking as the cards and test capture.
function RecognitionOverlay({ reading }) {
  // A held letter may differ from the latest ranking. Never attach the
  // current runner-up or distance to an older confirmed result.
  if (reading.held) return <div className="camera-recognition" aria-hidden="true">
    <span className="camera-recognition-letter">{reading.label}</span>
  </div>
  const best = reading.joints?.best
  if (!best) return null
  const unsure = reading.label === 'Unsure'
  if (!unsure && reading.label !== best.letter) return null
  const runnerUp = reading.joints.runnerUp
  return <div className={`camera-recognition${unsure ? ' camera-recognition-unsure' : ''}`} aria-hidden="true">
    <span className="camera-recognition-letter">{best.letter}</span>
    {unsure ? <span className="camera-recognition-caption">Closest match · Unsure</span>
      : runnerUp && <span className="camera-recognition-runner"><strong>{runnerUp.letter}</strong> Runner-up</span>}
  </div>
}

function RecognitionResults({ reading }) {
  return <>
    <div role="status">
      <p className="free-practice-result"><strong>{reading.label}</strong></p>
      {reading.reason && <p className="free-practice-reason">{reading.reason}</p>}
    </div>
    <div className="free-practice-matchers free-practice-primary">
      <MatcherCard title="Normalized joints · Primary matcher" explanation="Joint-position distance in palm widths." result={reading.joints} />
    </div>
    <details className="free-practice-backup">
      <summary>Backup diagnostics · Pose summary</summary>
      <div className="free-practice-matchers free-practice-primary">
        <MatcherCard title="Pose summary" explanation="Difference in finger bends, directions, and distances." result={reading.pose} />
      </div>
    </details>
  </>
}

export default function FreePracticePanel({ cameraOn, recognitionRef, overlayTarget, vocabulary }) {
  const test = useRecognitionTest()
  const [jointCutoff, setJointCutoff] = useState(FREE_MATCH_LIMITS.joints)
  const [cutoffInput, setCutoffInput] = useState(FREE_MATCH_LIMITS.joints.toFixed(2))
  const { library, error } = vocabulary

  function updateCutoff(value) {
    const next = Math.round(Math.min(maxCutoff, Math.max(minCutoff, value)) * 100) / 100
    setCutoffInput(next.toFixed(2))
    if (next === jointCutoff) return
    setJointCutoff(next)
    test.changeCutoff(next)
  }
  const count = library?.matrices.labels.length ?? 0
  const waiting = !import.meta.env.DEV ? 'Start with npm run dev to load the local vocabulary.'
    : error || (!library ? 'Loading vocabulary…' : !count ? 'No compatible right-hand references found.' : 'Enable the camera')
  return <section className="free-practice" aria-label="Free Practice results">
    <h2>Free Practice</h2>
    {!!library?.incompatible && <p>{library.incompatible} drafts skipped because they lack compatible right-hand features.</p>}
    <div className="free-practice-cutoff">
      <label>Joint distance cutoff <strong>{jointCutoff.toFixed(2)}</strong>
        <input type="range" min={minCutoff} max={maxCutoff} step=".01" value={jointCutoff}
          onChange={event => updateCutoff(event.target.valueAsNumber)} />
      </label>
      <label>Exact cutoff
        <input type="number" min={minCutoff} max={maxCutoff} step=".01" value={cutoffInput}
          onChange={event => setCutoffInput(event.target.value)}
          onBlur={event => updateCutoff(Number.isFinite(event.target.valueAsNumber) ? event.target.valueAsNumber : jointCutoff)}
          onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} />
      </label>
      <button type="button" onClick={() => updateCutoff(FREE_MATCH_LIMITS.joints)}>Reset to 0.15</button>
    </div>
    {/* A cutoff change begins a fresh confirmation window. */}
    {cameraOn && count ? <LiveRecognition key={jointCutoff} matrices={library.matrices} recognitionRef={recognitionRef}
      record={test.record} jointCutoff={jointCutoff} overlayTarget={overlayTarget} />
      : <RecognitionResults reading={{ label: waiting }} />}
    <div className="data-actions" role="group" aria-label="Recognition test controls">
      {test.phase === 'running' ? <button type="button" onClick={test.stop}>Stop test</button>
        : <button type="button" disabled={!cameraOn || !count}
          onClick={() => test.start(library.matrices.labels, jointCutoff)}>{test.phase === 'finished' ? 'Start new test' : 'Start test'}</button>}
      {test.phase !== 'idle' && <span role="timer" aria-label="Test elapsed time">
        {(test.elapsedMs / 1000).toFixed(1)} s
      </span>}
      {test.phase === 'running' && <span>Recording at cutoff {jointCutoff.toFixed(2)}</span>}
      {test.phase === 'finished' && <button type="button" onClick={test.exportTest}>Export test</button>}
    </div>
  </section>
}
