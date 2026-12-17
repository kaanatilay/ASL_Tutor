import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { getHandDisplay } from './handPresence.js'
import useRecognitionTest from './useRecognitionTest.js'
import { advanceFreeWindow, FREE_CONFIRMATIONS, FREE_MINIMUM_SAMPLES,
  FREE_MATCH_LIMITS, FREE_MINIMUM_SPAN_MS, rankFreeMatches } from './freeRecognition.js'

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

function explainDecision({ joints, candidate }, confirmations) {
  if (candidate) return confirmations < FREE_CONFIRMATIONS
    ? `Confirming ${candidate}. ${confirmations} of ${FREE_CONFIRMATIONS} updates.` : ''
  if (!joints.best) return 'No compatible match is available.'
  const reasons = []
  if (!joints.withinLimit) reasons.push('best match exceeds the distance cutoff')
  if (joints.closeRace) reasons.push('runner-up is too close')
  return `Normalized joints: ${reasons.join(' and ')}.`
}

function LiveRecognition({ matrices, handSampleRef, record, jointCutoff, overlayTarget }) {
  const [reading, setReading] = useState({ label: 'Show one right hand' })

  useEffect(() => {
    let samples = []
    let previousCandidate = null
    let confirmations = 0
    let lastSampleTime = null
    let trackingInterrupted = false
    const timer = setInterval(() => {
      const now = performance.now()
      const right = getHandDisplay(handSampleRef.current, 'Right', now)
      const left = getHandDisplay(handSampleRef.current, 'Left', now)
      const hadSamples = samples.length > 0
      samples = advanceFreeWindow(samples, left.live ? null : right.sample, now)
      const last = samples.at(-1)
      // Send the same reading to the UI and the optional test capture.
      function publish(nextReading, state) {
        setReading(nextReading)
        record(now, nextReading, { state, samples: samples.length, interrupted: trackingInterrupted,
          rightHandConfidence: right.score ?? null })
      }
      if (samples.length < FREE_MINIMUM_SAMPLES ||
          last.timestampMs - samples[0].timestampMs < FREE_MINIMUM_SPAN_MS) {
        if (hadSamples && samples.length <= 1) trackingInterrupted = true
        previousCandidate = null
        confirmations = 0
        lastSampleTime = null
        const reason = left.live ? 'Free Practice uses one right hand only.'
          : trackingInterrupted ? 'Tracking interrupted. Collecting a fresh window when your right hand is visible.'
            : samples.length ? 'Collecting enough consecutive tracked samples for a comparison.' : ''
        publish({ label: samples.length ? 'Hold briefly' : 'Show one right hand', reason },
          left.live ? 'left-hand-visible' : samples.length ? 'collecting' : 'no-usable-right-hand')
        return
      }
      trackingInterrupted = false
      if (last.timestampMs === lastSampleTime) return
      lastSampleTime = last.timestampMs
      try {
        const result = rankFreeMatches(samples, matrices, jointCutoff)
        const { candidate } = result
        confirmations = candidate && candidate === previousCandidate ? confirmations + 1 : 1
        previousCandidate = candidate
        publish({ ...result, label: candidate ? confirmations >= FREE_CONFIRMATIONS ? candidate : 'Hold briefly' : 'Unsure',
          reason: explainDecision(result, confirmations) }, 'matched-window')
      } catch {
        previousCandidate = null
        confirmations = 0
        publish({ label: 'Unsure', reason: 'The tracked points could not produce all required pose measurements.' }, 'measurement-unavailable')
      }
    }, 50)
    return () => clearInterval(timer)
  }, [handSampleRef, matrices, record, jointCutoff])

  return <>
    <RecognitionResults reading={reading} />
    {overlayTarget && createPortal(<RecognitionOverlay reading={reading} />, overlayTarget)}
  </>
}

// The camera uses the same primary ranking as the cards and test capture.
function RecognitionOverlay({ reading }) {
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

export default function FreePracticePanel({ cameraOn, handSampleRef, overlayTarget, vocabulary }) {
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
    {cameraOn && count ? <LiveRecognition key={jointCutoff} matrices={library.matrices} handSampleRef={handSampleRef}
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
