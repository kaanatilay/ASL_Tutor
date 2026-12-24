import { useEffect, useRef, useState } from 'react'
import { analyzeVideo, samplePlan, sampleRate } from './videoDiagnostics.js'

// Keep the disclosure open when the user changes the selected interval.
// Remount only the analysis when the requested sample times change.
export default function SourceDiagnostics({ recording, resolution, duration, start, end, targets, busy,
  choice, setChoice, support, plan: extraction }) {
  const { file, url } = recording
  const plan = duration && samplePlan(duration, start, end, targets)
  const format = file.name.match(/\.([a-z0-9]{1,12})$/i)?.[1].toUpperCase() || file.type || 'Unknown'
  return <details className="annotation-panel source-diagnostics" open>
    <summary>Source diagnostics</summary>
    <dl>
      <div><dt>Resolution</dt><dd>{resolution || 'Unavailable'}</dd></div>
      <div><dt>File</dt><dd>{format} · {(file.size / 1e6).toFixed(2)} MB</dd></div>
      <div><dt>Duration</dt><dd>{duration ? duration.toFixed(3) + ' s' : 'Unavailable'}</dd></div>
      {targets ? <div><dt>Average source rate</dt><dd>{support?.fps ? support.fps.toFixed(1) + ' fps' : '—'}</dd></div>
        : <div><dt>Extraction rate</dt><dd>{sampleRate} samples/s</dd></div>}
    </dl>
    {targets && <fieldset disabled={busy}>
      <legend>Extraction method</legend>
      <div className="recording-file-tabs">
        {[['auto', 'Auto'], ['source', 'Source frames'], ['fixed', 'Fixed 20 Hz']].map(([id, label]) =>
          <button key={id} type="button" aria-pressed={choice === id} onClick={() => setChoice(id)}>{label}</button>)}
      </div>
      <p role="status">{extraction.message}</p>
      <small>Changes apply on Track. Save draft to keep the new measurements.</small>
    </fieldset>}
    {plan && <Analysis key={plan.times.join(',')} plan={plan} url={url} busy={busy} />}
  </details>
}

// Analysis is opt-in. A new file or range cancels old work and clears
// stale results without changing the user's saved annotation.
function Analysis({ plan, url, busy }) {
  const controller = useRef(null)
  const [progress, setProgress] = useState(null)
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => () => controller.current?.abort(), [])
  async function run() {
    const job = new AbortController()
    controller.current = job
    setProgress(0)
    setError('')
    setReport(null)
    try {
      const next = await analyzeVideo(url, plan.times, job.signal, setProgress)
      if (!job.signal.aborted) setReport(next)
    } catch (reason) {
      if (!job.signal.aborted) setError(reason.message)
    } finally {
      setProgress(null)
      controller.current = null
    }
  }

  const count = plan.times.length
  const timing = report?.timing
  const repeated = report && count - report.distinct
  return <>
    <div className="source-actions">
      <span>{plan.label}{plan.truncated && ' · first 12 s'} · {sampleRate} Hz diagnostic · {plan.times[0].toFixed(3)}–{plan.times.at(-1).toFixed(3)} s</span>
      {progress === null ? <button type="button" disabled={busy} onClick={run}>Analyze video</button>
        : <><span>{progress === count ? 'Checking playback timing…' : `Sampling ${progress} / ${count}`}</span>
          <button type="button" onClick={() => controller.current?.abort()}>Cancel analysis</button></>}
    </div>
    {error && <p role="alert">{error}</p>}
    {report && <div role="status">
      <dl>
        <div><dt>Playback frame spacing</dt><dd>{timing
          ? `${timing.low.toFixed(1)}–${timing.high.toFixed(1)} ms` : 'Unavailable'}</dd></div>
        <div><dt>Distinct images</dt><dd>{report.distinct} of {count}</dd></div>
        <div><dt>Brightness</dt><dd>{report.brightness.toFixed(1)} / 255</dd></div>
        <div><dt>Contrast</dt><dd>{report.contrast.toFixed(1)}</dd></div>
        <div><dt>Sharpness estimate</dt><dd>{report.sharpness.toFixed(1)}</dd></div>
      </dl>
      {timing?.varied && <p className="source-note">Frame spacing varied during the playback check.</p>}
      {repeated > 0 && <p className="source-note">{repeated} of {count} samples matched an earlier thumbnail. This can happen during holds or when sampling faster than the camera captures.</p>}
      <p>Brightness, contrast and edge strength are whole-frame averages. A sharp background can hide finger blur.
        Frame spacing shows the middle 80% of observed gaps during a short playback check.</p>
    </div>}
  </>
}

