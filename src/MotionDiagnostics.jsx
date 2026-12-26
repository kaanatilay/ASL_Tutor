import { useEffect, useRef, useState } from 'react'

// Keep every tick at its true time. On narrow screens omit only labels
// that would overlap the preceding number, leaving the ticks intact.
function TargetTicks({ targets, percent }) {
  const ticks = useRef(null)
  useEffect(() => {
    const strip = ticks.current
    const observer = new ResizeObserver(() => {
      let edge = -Infinity
      for (const label of strip.children) {
        const { left, right } = label.getBoundingClientRect()
        label.classList.toggle('tick-only', left < edge)
        if (left >= edge) edge = right + 4
      }
    })
    observer.observe(strip)
    return () => observer.disconnect()
  }, [targets])
  return <div ref={ticks}>{targets.map(({ timeMs }, i) => timeMs !== null &&
    <span key={i} style={{ left: percent(timeMs) }}>T{i + 1}</span>)}</div>
}

// Translate the engine's reasons without changing its quality thresholds.
const explanations = {
  'no-hand': 'No hand detected',
  'no-sample': 'No tracking sample',
  'uncertain-handedness': 'Low hand confidence',
  'unexpected-hand': 'Unexpected hand detected',
  'multiple-hands': 'Multiple hands detected',
}

// These buttons inspect the tracked video only. Keep unset slots in sequence
// so the numbering always agrees with the editable target cards above.
function TargetReliability({ targets, time, seek }) {
  return <section className="target-reliability" aria-label="Target reliability">
    <h3>Target reliability</h3>
    <div className="target-list">
      {targets.map(({ timeMs, status, reason }, i) => {
        const unset = timeMs === null
        // Allow for sub-millisecond rounding in the browser video clock.
        const current = !unset && Math.abs(timeMs - time) < .5
        return <button key={i} type="button" disabled={unset} data-quality={status}
          aria-current={current ? 'time' : undefined} onClick={() => seek(timeMs)}>
          <strong>Target {i + 1}</strong>
          <span>{unset ? 'Time not assigned' : (timeMs / 1000).toFixed(3) + ' s'}</span>
          <span className="target-status">{status}</span>
          {reason && <small>{explanations[reason] ?? 'Unreliable landmark geometry'}</small>}
        </button>
      })}
    </div>
  </section>
}

// Keep the playhead local so playback never repeats the landmark analysis.
function QualityTimeline({ report, videoRef }) {
  const { interval: { startMs, endMs }, motion, targets, spans } = report
  const [time, setTime] = useState(startMs)
  const width = duration => 100 * duration / (endMs - startMs) + '%'
  const percent = ms => width(ms - startMs)
  useEffect(() => {
    const video = videoRef.current
    function sync() {
      setTime(Math.max(startMs, Math.min(endMs, video.currentTime * 1000)))
    }
    sync()
    video.addEventListener('timeupdate', sync)
    return () => video.removeEventListener('timeupdate', sync)
  }, [videoRef, startMs, endMs])

  // Pause on inspection so the chosen moment stays visible in the preview.
  function seek(ms) {
    videoRef.current.pause()
    videoRef.current.currentTime = ms / 1000
    setTime(ms)
  }
  const current = spans.find(s => time < s.endMs) ?? spans.at(-1)
  const reading = (time / 1000).toFixed(3) + ' s · ' + current.status
  return <>
    <div className="source-actions"><strong>Tracking quality</strong><span>{reading}</span></div>
    <div className="quality-track">
      {/* Place spans by elapsed time, including a partially visible first frame. */}
      {spans.map(s => <i key={s.startMs} className={s.status}
        style={{ left: percent(s.startMs), width: width(s.endMs - s.startMs) }} />)}
      {motion && <>
        <i className="context" style={{ left: 0, width: percent(motion.startMs) }} />
        <i className="context" style={{ left: percent(motion.endMs), right: 0 }} />
      </>}
      <TargetTicks targets={targets} percent={percent} />
      <b style={{ left: percent(time) }} />
      <input type="range" min={startMs} max={endMs} step="any" value={time}
        aria-label="Seek tracked interval" aria-valuetext={reading} onChange={event => seek(event.currentTarget.valueAsNumber)} />
    </div>
    <div className="quality-times"><span>Start · {(startMs / 1000).toFixed(3)} s</span>
      <span>End · {(endMs / 1000).toFixed(3)} s</span></div>
    <div className="quality-key">
      <span><i className="usable" />Usable</span><span><i className="uncertain" />Uncertain</span>
      <span><i className="missing" />Missing</span>
      {motion && <span>Faded areas fall outside the marked motion.</span>}
    </div>
    <TargetReliability targets={targets} time={time} seek={seek} />
  </>
}

// Only tracked motion drafts mount this panel. Incomplete drafts still have
// a reviewable interval, but cannot yet supply a marked motion duration.
export default function MotionDiagnostics({ report, videoRef }) {
  const { motion, markedCount, usableTargets, targets, sampleCount } = report
  const summary = motion ?? report.interval
  const unset = targets.length - markedCount
  return <details className="source-diagnostics motion-diagnostics" open>
    <summary>Motion diagnostics</summary>
    <dl>
      <div><dt>Usable coverage</dt><dd>{summary.coveragePercent.toFixed(1)}%</dd></div>
      <div><dt>Usable targets</dt><dd>{usableTargets} / {markedCount}{unset > 0 && ' · ' + unset + ' unset'}</dd></div>
      <div><dt>Longest gap</dt><dd>{Math.round(summary.longestGapMs)} ms</dd></div>
      <div><dt>Interval samples</dt><dd>{sampleCount}</dd></div>
    </dl>
    <p>{motion ? 'Coverage and gaps use the first through last marked target.'
      : 'Showing the full interval until at least two targets are marked.'} Select a time to pause and inspect the preview.</p>
    <QualityTimeline report={report} videoRef={videoRef} />
  </details>
}
