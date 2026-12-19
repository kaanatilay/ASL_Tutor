import { UNSURE_HOLD_MS } from './recognitionDisplay.js'
import { FREE_CONFIRMATION_MS, FREE_MATCH_LIMITS, FREE_MAXIMUM_GAP_MS, FREE_MINIMUM_SAMPLES,
  FREE_MINIMUM_SPAN_MS, FREE_WINDOW_MS } from './freeRecognition.js'

export const UNKNOWN = 'Unknown gesture'
export const REST = 'Transition / Rest'

// Count updates separately from attempts. A missed attempt has no first-hit time.
function totals() {
  return { attempts: 0, updates: 0, correct: 0, incorrect: 0, unsure: 0, pending: 0,
    unavailable: 0, collecting: 0, losses: 0, hits: 0, firstHitTotalMs: 0, confusions: {} }
}

// A held overlay is presentation only. Unknown tests measure false accepts
// independently so correct rejections never inflate the letter score.
function outcomeFor(target, state, prediction) {
  if (target === REST) return 'excluded'
  if (state === 'confirmed') return prediction === target ? 'correct' : 'incorrect'
  if (state === 'unsure' && target === UNKNOWN) return 'correct'
  if (['pending', 'collecting', 'unsure'].includes(state)) return state
  return 'unavailable'
}

// Keep the existing two rankings, with no camera frames or landmark arrays.
function ranking(result) {
  return result ? { ...result, acceptedLetter: result.withinLimit && !result.closeRace ? result.best.letter : null } : null
}

export function createRecognitionSession() {
  let selected = null, active = null, startedAt = 0, previous = null
  const report = {
    schemaVersion: 5, durationMs: 0, segments: [], observations: [], cutoffChanges: [],
    byTarget: {}, letters: totals(),
    settings: { unsureHoldMs: UNSURE_HOLD_MS, windowMs: FREE_WINDOW_MS, minimumSamples: FREE_MINIMUM_SAMPLES,
      minimumSpanMs: FREE_MINIMUM_SPAN_MS, maximumGapMs: FREE_MAXIMUM_GAP_MS,
      confirmationMs: FREE_CONFIRMATION_MS, ...FREE_MATCH_LIMITS, primaryMatcher: 'joints' },
  }
  const elapsed = now => report.durationMs + (active ? Math.max(0, Math.round(now - startedAt)) : 0)

  // Each resume starts a distinct take. Record its vocabulary in case Free
  // Practice reloaded the library between takes. Paused time is excluded.
  function start(now, references, cutoff) {
    if (active || !selected || !references?.length ||
      (![REST, UNKNOWN].includes(selected) && !references.some(r => r.letter === selected))) return
    startedAt = now
    previous = null
    active = { id: report.segments.length + 1, target: selected, startMs: report.durationMs,
      references: references.map(({ letter, recordingId }) => ({ letter, recordingId })),
      durationMs: null, firstCorrectMs: null, counts: totals() }
    report.segments.push(active)
    report.byTarget[selected] ??= totals()
    for (const row of rows()) row.attempts++
    changeCutoff(cutoff, now)
  }

  function pause(now) {
    if (!active) return
    report.durationMs = elapsed(now)
    active.durationMs = report.durationMs - active.startMs
    active = null
  }

  function changeCutoff(jointCutoff, now) {
    if (active) report.cutoffChanges.push({ segment: active.id, elapsedMs: elapsed(now), jointCutoff })
  }

  // Maintain incremental aggregates so refreshing the panel never scans the log.
  function rows() {
    const list = [active.counts, report.byTarget[selected]]
    if (selected !== UNKNOWN && selected !== REST) list.push(report.letters)
    return list
  }

  function record(now, reading, tracking) {
    if (!active || now < startedAt) return
    const elapsedMs = elapsed(now)
    const prediction = tracking.state === 'confirmed' ? reading.candidate : null
    const outcome = outcomeFor(selected, tracking.state, prediction)
    const first = outcome === 'correct' && active.firstCorrectMs === null
    if (first) active.firstCorrectMs = elapsedMs - active.startMs
    for (const row of rows()) {
      row.updates++
      if (outcome === 'excluded') continue
      row[outcome]++
      if (first) {
        row.hits++
        row.firstHitTotalMs += active.firstCorrectMs
      }
      if (previous === 'correct' && outcome !== 'correct') row.losses++
      if (outcome === 'incorrect') row.confusions[prediction] = (row.confusions[prediction] ?? 0) + 1
    }
    previous = outcome
    report.observations.push({ segment: active.id, target: selected, elapsedMs, tracking, outcome,
      prediction, displayedResult: reading.label, reason: reading.reason || null,
      jointCutoff: report.cutoffChanges.at(-1).jointCutoff, joints: ranking(reading.joints), pose: ranking(reading.pose) })
  }

  return {
    start, pause, record, changeCutoff,
    select(target, now) {
      if (selected !== target) pause(now)
      selected = target
    },
    status(now) {
      return { selected, running: Boolean(active), elapsedMs: elapsed(now), takes: report.segments.length,
        letters: structuredClone(report.letters), byTarget: structuredClone(report.byTarget), latest: report.observations.at(-1) }
    },
    // A download is a snapshot. Future resumes do not change an earlier export.
    exportJson() { return !active && report.segments.length ? JSON.stringify(report, null, 2) : null },
  }
}
