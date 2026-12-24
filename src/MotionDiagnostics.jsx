import { useEffect, useMemo, useRef, useState } from 'react'
import { analyzeMotionQuality } from './motionQuality.js'

// Editor marks use seconds while tracking and quality spans use milliseconds.
function analyze(result) {
  const { start, end, frames, extraction, targets } = result
  return analyzeMotionQuality({ startMs: start * 1000, endMs: end * 1000, frames, extraction },
    targets.map(t => t === null ? null : t * 1000))
}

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
  function seek(event) {
    const ms = event.currentTarget.valueAsNumber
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
        aria-label="Seek tracked interval" aria-valuetext={reading} onChange={seek} />
    </div>
    <div className="quality-times"><span>Start · {(startMs / 1000).toFixed(3)} s</span>
      <span>End · {(endMs / 1000).toFixed(3)} s</span></div>
    <div className="quality-key">
      <span><i className="usable" />Usable</span><span><i className="uncertain" />Uncertain</span>
      <span><i className="missing" />Missing</span>
      {motion && <span>Faded areas fall outside the marked motion.</span>}
    </div>
  </>
}

// Only tracked motion drafts mount this panel. Incomplete drafts still have
// a reviewable interval, but cannot yet supply a marked motion duration.
export default function MotionDiagnostics({ result, videoRef }) {
  const report = useMemo(() => analyze(result), [result])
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
