import { useEffect, useRef, useState } from 'react'
import { BASELINE_GAP_MS, createPerformanceRun, setMeter } from './performanceMetrics.js'
import { FREE_MAXIMUM_GAP_MS } from './freeRecognition.js'

const ms = value => value == null ? '—' : value.toFixed(1) + ' ms'
const pad = n => String(Math.floor(n)).padStart(2, '0')

// A local download contains only timings, counts and the conditions of each interval.
function download(report) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'asl-performance-' + Date.now() + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function PerformancePanel({ paused, onPause, cameraOn, freePractice, demoMode, handStatus }) {
  const stopRef = useRef(null)
  const [running, setRunning] = useState(false)
  const [run, setRun] = useState(createPerformanceRun)
  const [status, setStatus] = useState(() => run.status())
  const { row, count, elapsedMs } = status
  const timer = pad(elapsedMs / 60000) + ':' + pad(elapsedMs / 1000 % 60)
  const hands = cameraOn ? handStatus.filter(hand => hand.live).map(hand => hand.side) : []


  // Only recording and test conditions control the meter. Collapsing the panel
  // leaves it running. Stop, mode changes and backgrounding save the last slice.
  useEffect(() => {
    if (!running) return
    let interval
    function stop() {
      if (interval == null) return
      clearInterval(interval)
      interval = null
      setMeter(null)
      run.flush(performance.now())
    }
    function sync() {
      stop()
      if (document.hidden) return
      setMeter(run.begin(performance.now(), { demoMode, paused, cameraOn, freePractice }))
      interval = setInterval(() => {
        run.flush(performance.now())
        setStatus(run.status())
      }, 1000)
    }
    sync()
    stopRef.current = stop
    document.addEventListener('visibilitychange', sync)
    return () => {
      stopRef.current = null
      document.removeEventListener('visibilitychange', sync)
      stop()
    }
  }, [run, running, demoMode, paused, cameraOn, freePractice])

  return <details className="performance-panel">
    <summary>Performance diagnostics · Dev
      <span className={running ? 'perf-running' : ''}>{running ? '● Recording' : count ? 'Stopped' : 'Ready'} {timer}</span>
    </summary>
    <div className="viewer-controls">
      <button type="button" onClick={() => {
        if (running) {
          stopRef.current?.()
          setStatus(run.status())
        }
        setRunning(!running)
      }}>
        {running ? 'Stop performance test' : count ? 'Resume performance test' : 'Start performance test'}
      </button>
      <button type="button" disabled={running || !count} onClick={() => download(run.report())}>Export performance</button>
      <button type="button" disabled={running || !count} onClick={() => {
        const fresh = createPerformanceRun()
        setRun(fresh)
        setStatus(fresh.status())
      }}>Reset readings</button>
    </div>
    <p>{count} intervals saved in memory. Stop and export before leaving Practice or refreshing.</p>
    <label><input type="checkbox" checked={!paused && !demoMode} disabled={demoMode}
      onChange={event => onPause(!event.target.checked)} /> 3D mirroring</label>
    <p>{demoMode ? 'Demo is active. Return to Live mirror to compare rendering on and off.'
      : 'Use this checkbox for the comparison. It leaves camera tracking and recognition running.'}</p>
    <dl>
      <dt>Camera</dt><dd>{cameraOn ? 'On' : 'Off'}</dd>
      <dt>Tracked hands</dt><dd>{hands.join(' + ') || 'None'}</dd>
      <dt>Free Practice</dt><dd>{freePractice ? 'On' : 'Off'}</dd>
    </dl>
    {!freePractice && <p className="perf-warning">Enable Free Practice to measure recognition.</p>}
    {freePractice && cameraOn && (hands.length !== 1 || hands[0] !== 'Right') &&
      <p className="perf-warning">Show just your right hand for recognition.</p>}
    <strong>{running ? 'Latest interval' : 'Last recorded interval'}</strong>
    <dl>
      <dt>3D rendering</dt><dd>{row ? row.renderFps + ' FPS' : '—'}</dd>
      <dt>Tracking path</dt><dd>{row?.path ? (row.path === 'main' ? 'Main thread' : 'Worker') + ' · ' + row.backend : '—'}</dd>
      {row?.fallbackReason && <><dt>Fallback reason</dt><dd>{row.fallbackReason}</dd></>}
      <dt>Video frames observed</dt><dd>{row ? row.observedFps + ' FPS' : '—'}</dd>
      <dt>Skipped while busy</dt><dd>{row?.skipped ?? '—'}</dd>
      <dt>Frame to result</dt><dd>{ms(row?.resultDelay.meanMs)}</dd>
      <dt>Longest UI frame gap</dt><dd>{ms(row?.uiGap.maxMs)}</dd>
      <dt>Samples per recognition window</dt><dd>{row?.meanSamples ?? '—'}</dd>
      <dt>Hand tracking</dt><dd>{row ? row.trackerFps + ' FPS' : '—'}</dd>
      <dt>Tracking time</dt><dd>{ms(row?.tracker.meanMs)}</dd>
      <dt>Recognition time</dt><dd>{ms(row?.matcher.meanMs)}</dd>
      <dt>Recognition comparisons</dt><dd>{row?.comparisons ?? '—'}</dd>
      <dt>Tracking gaps ≥ {BASELINE_GAP_MS} / ≥ {FREE_MAXIMUM_GAP_MS} ms</dt><dd>{row ? row.gaps + ' / ' + row.resetGaps : '—'}</dd>
      <dt>Collecting samples</dt><dd>{row?.decisions.collecting ?? '—'}</dd>
      <dt>Tracking interruptions</dt><dd>{row?.decisions.interrupted ?? '—'}</dd>
      <dt>Unsure matches</dt><dd>{row?.decisions.unsure ?? '—'}</dd>
      <dt>Pending confirmation</dt><dd>{row?.decisions.pending ?? '—'}</dd>
      <dt>Confirmed updates</dt><dd>{row?.decisions.confirmed ?? '—'}</dd>
    </dl>
    <p>Frame to result includes copying and tracking. Video FPS counts frames observed by the page.
      Recording continues when collapsed. Time in hidden tabs is excluded.</p>
  </details>
}


