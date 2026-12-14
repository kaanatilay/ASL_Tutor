import { useEffect, useState } from 'react'
import { getHandDisplay } from './handPresence.js'
import { advanceFreeWindow, buildReferenceMatrices, FREE_CONFIRMATIONS, FREE_MINIMUM_SAMPLES,
  FREE_MINIMUM_SPAN_MS, rankFreeMatches } from './freeRecognition.js'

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

function explainDecision({ joints, pose, candidate }, confirmations) {
  if (candidate) return confirmations < FREE_CONFIRMATIONS
    ? `Both matchers agree on ${candidate}. Confirming ${confirmations} of ${FREE_CONFIRMATIONS} updates.` : ''
  if (joints.best?.letter && pose.best?.letter && joints.best.letter !== pose.best.letter) {
    return `Matchers disagree. Normalized joints chose ${joints.best.letter} and Pose summary chose ${pose.best.letter}.`
  }
  const blocked = [['Normalized joints', joints], ['Pose summary', pose]].flatMap(([name, result]) => {
    const reasons = []
    if (result.best && !result.withinLimit) reasons.push('best match exceeds the distance limit')
    if (result.closeRace) reasons.push('runner-up is too close')
    return reasons.length ? [`${name}: ${reasons.join(' and ')}.`] : []
  })
  return blocked.join(' ') || 'No compatible match is available.'
}

function LiveRecognition({ matrices, handSampleRef }) {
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
      if (samples.length < FREE_MINIMUM_SAMPLES ||
          last.timestampMs - samples[0].timestampMs < FREE_MINIMUM_SPAN_MS) {
        if (hadSamples && samples.length <= 1) trackingInterrupted = true
        previousCandidate = null
        confirmations = 0
        lastSampleTime = null
        const reason = left.live ? 'Free Practice uses one right hand only.'
          : trackingInterrupted ? 'Tracking interrupted. Collecting a fresh window when your right hand is visible.'
            : samples.length ? 'Collecting enough consecutive tracked samples for a comparison.' : ''
        setReading({ label: samples.length ? 'Hold briefly' : 'Show one right hand', reason })
        return
      }
      trackingInterrupted = false
      if (last.timestampMs === lastSampleTime) return
      lastSampleTime = last.timestampMs
      try {
        const result = rankFreeMatches(samples, matrices)
        const { candidate } = result
        confirmations = candidate && candidate === previousCandidate ? confirmations + 1 : 1
        previousCandidate = candidate
        setReading({ ...result, label: candidate ? confirmations >= FREE_CONFIRMATIONS ? candidate : 'Hold briefly' : 'Unsure',
          reason: explainDecision(result, confirmations) })
      } catch {
        previousCandidate = null
        confirmations = 0
        setReading({ label: 'Unsure', reason: 'The tracked points could not produce all required pose measurements.' })
      }
    }, 50)
    return () => clearInterval(timer)
  }, [handSampleRef, matrices])

  return <RecognitionResults reading={reading} />
}

function RecognitionResults({ reading }) {
  return <>
    <div role="status">
      <p className="free-practice-result"><strong>{reading.label}</strong></p>
      {reading.reason && <p className="free-practice-reason">{reading.reason}</p>}
    </div>
    <div className="free-practice-matchers">
      <MatcherCard title="Normalized joints" explanation="Average joint-position difference in palm widths." result={reading.joints} />
      <MatcherCard title="Pose summary" explanation="Difference in finger bends, directions, and distances." result={reading.pose} />
    </div>
  </>
}

export default function FreePracticePanel({ cameraOn, handSampleRef }) {
  const [library, setLibrary] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const controller = new AbortController()
    fetch('/__asl/recognition-vocabulary', { headers: { 'X-ASL-Local': '1' }, signal: controller.signal })
      .then(async response => {
        const { references, incompatible, error } = await response.json()
        if (!response.ok) throw new Error(error)
        if (!controller.signal.aborted) setLibrary({ matrices: buildReferenceMatrices(references), incompatible })
      }).catch(error => {
        if (!controller.signal.aborted) setError(`Could not load vocabulary: ${error.message}`)
      })
    return () => controller.abort()
  }, [])
  const count = library?.matrices.labels.length ?? 0
  const letters = [...new Set(library?.matrices.labels.map(entry => entry.letter))].sort().join(', ')
  const waiting = !import.meta.env.DEV ? 'Start with npm run dev to load the local vocabulary.'
    : error || (!library ? 'Loading vocabulary…' : !count ? 'No compatible right-hand references found.' : 'Enable the camera')
  return <section className="free-practice" aria-label="Free Practice results">
    <h2>Free Practice</h2>
    {count > 0 && <p>Experimental vocabulary · {letters} · {count} {count === 1 ? 'reference' : 'references'}</p>}
    {!!library?.incompatible && <p>{library.incompatible} drafts skipped because they lack compatible right-hand features.</p>}
    {cameraOn && count ? <LiveRecognition matrices={library.matrices} handSampleRef={handSampleRef} />
      : <RecognitionResults reading={{ label: waiting }} />}
  </section>
}
