import { useCallback, useEffect, useRef, useState } from 'react'
import { UNSURE_HOLD_MS } from './recognitionDisplay.js'
import { FREE_CONFIRMATION_MS, FREE_MATCH_LIMITS, FREE_MAXIMUM_GAP_MS, FREE_MINIMUM_SAMPLES,
  FREE_MINIMUM_SPAN_MS, FREE_WINDOW_MS } from './freeRecognition.js'

export default function useRecognitionTest() {
  const run = useRef(null)
  const [phase, setPhase] = useState('idle')
  const [elapsedMs, setElapsedMs] = useState(0)

  useEffect(() => {
    if (phase !== 'running') return
    const timer = setInterval(() => setElapsedMs(performance.now() - run.current.startedAt), 100)
    return () => clearInterval(timer)
  }, [phase])

  // Capture recognition updates directly, including tracking loss between successful matches.
  const record = useCallback((now, reading, tracking) => {
    const current = run.current
    if (!current || current.report.durationMs !== null || now < current.startedAt) return
    const matcher = result => result ? {
      ...result, acceptedLetter: result.withinLimit && !result.closeRace ? result.best.letter : null,
    } : null
    current.report.observations.push({
      elapsedMs: Math.round(now - current.startedAt),
      tracking,
      displayedResult: reading.label,
      reason: reading.reason || null,
      jointCutoff: current.report.cutoffChanges.at(-1).jointCutoff,
      joints: matcher(reading.joints),
      pose: matcher(reading.pose),
    })
  }, [])

  function start(references, jointCutoff) {
    run.current = {
      startedAt: performance.now(),
      report: {
        schemaVersion: 4,
        durationMs: null,
        references,
        settings: { unsureHoldMs: UNSURE_HOLD_MS, windowMs: FREE_WINDOW_MS, minimumSamples: FREE_MINIMUM_SAMPLES,
          minimumSpanMs: FREE_MINIMUM_SPAN_MS, maximumGapMs: FREE_MAXIMUM_GAP_MS,
          confirmationMs: FREE_CONFIRMATION_MS, ...FREE_MATCH_LIMITS, joints: jointCutoff, primaryMatcher: 'joints' },
        cutoffChanges: [{ elapsedMs: 0, jointCutoff }],
        observations: [],
      },
    }
    setElapsedMs(0)
    setPhase('running')
  }

  function changeCutoff(jointCutoff) {
    const current = run.current
    if (!current || current.report.durationMs !== null) return
    current.report.cutoffChanges.push({ elapsedMs: Math.round(performance.now() - current.startedAt), jointCutoff })
  }

  function stop() {
    const current = run.current
    if (!current || current.report.durationMs !== null) return
    current.report.durationMs = Math.round(performance.now() - current.startedAt)
    setElapsedMs(current.report.durationMs)
    setPhase('finished')
  }

  // Export only matcher and timing data from memory as a local browser download.
  function exportTest() {
    const report = run.current?.report
    if (!report || report.durationMs === null) return
    const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `asl-free-practice-test-${Date.now()}.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return { phase, elapsedMs, record, start, changeCutoff, stop, exportTest }
}
