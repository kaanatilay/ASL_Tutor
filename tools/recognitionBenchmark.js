import { buildReferenceMatrices, createFreeSession, rankFreeMatches } from '../src/freeRecognition.js'
import { createHandPresence, getHandDisplay, updateHandPresence } from '../src/handPresence.js'

const methods = ['joints', 'pose']

// Keep held-out source bytes out of the entire reference bank, even if a
// duplicate was saved with another letter or another recording ID.
export function splitFold(records, test) {
  const bank = records.filter(r => r.hash !== test.hash && r.recordingId !== test.recordingId)
  return { bank, eligible: bank.some(r => r.letter === test.letter),
    excluded: records.filter(r => !bank.includes(r)).map(r => r.recordingId) }
}

// Static scoring applies the same cutoff and runner-up separation as Free
// Practice. A single marked target cannot measure temporal confirmation.
export function decision(rank) {
  if (!rank?.best) return 'unavailable'
  return rank.withinLimit && !rank.closeRace ? rank.best.letter : 'unsure'
}

// Row labels are intended letters. Columns include rejections and missing
// measurements. Separate nearest-letter counts expose correct but rejected poses.
function summary() {
  return { total: 0, correct: 0, incorrect: 0, unsure: 0, pending: 0, unavailable: 0,
    nearestCorrect: 0, ranked: 0, matrix: {}, nearestMatrix: {} }
}

function count(matrix, letter, value) {
  const row = matrix[letter] ??= {}
  row[value] = (row[value] ?? 0) + 1
}

function add(stats, letter, prediction, rank) {
  stats.total++
  count(stats.matrix, letter, prediction)
  if (rank?.best) {
    stats.ranked++
    count(stats.nearestMatrix, letter, rank.best.letter)
    if (rank.best.letter === letter) stats.nearestCorrect++
  }
  const outcome = prediction === letter ? 'correct' : /^[A-Z]$/.test(prediction) ? 'incorrect' : prediction
  stats[outcome]++
}

// Start cold for each clip, retaining the original sample timestamps. Both
// representations get the same confirmation logic in independent sessions.
// The pose session is experimental and never feeds the app's displayed label.
export function replay(test, matrices, method, aggregate) {
  const presence = createHandPresence()
  const advance = createFreeSession(samples => {
    const match = rankFreeMatches(samples, matrices)
    const rank = match[method]
    if (method === 'joints') return match
    const accepted = decision(rank)
    return { ...match, candidate: /^[A-Z]$/.test(accepted) ? accepted : null }
  })
  const stats = summary()
  let firstHitMs = null, losses = 0, wasCorrect = false, previousTime = null
  const changes = []
  for (const { timestampMs: now, hands } of test.frames) {
    const snapshot = updateHandPresence(presence, {
      handedness: hands.map(h => h.handedness), landmarks: hands.map(h => h.landmarks),
      worldLandmarks: hands.map(h => h.worldLandmarks),
    }, now)
    const hand = getHandDisplay(snapshot, 'Left', now).live ? null : getHandDisplay(snapshot, 'Right', now).sample
    const { result, state } = advance(hand, now)
    const rank = result?.[method]
    const prediction = state === 'confirmed' ? result.candidate
      : !rank?.best ? 'unavailable' : state === 'pending' ? 'pending' : 'unsure'
    add(stats, test.letter, prediction, rank)
    add(aggregate, test.letter, prediction, rank)
    const correct = prediction === test.letter
    if (correct) firstHitMs ??= Math.round(now - test.startMs)
    if (wasCorrect && !correct) losses++
    if (changes.at(-1)?.prediction !== prediction || changes.at(-1)?.state !== state) {
      changes.push({ atMs: Math.round(now - test.startMs), prediction, state })
    }
    wasCorrect = correct
    previousTime = now
  }
  return { ...stats, firstHitMs, losses, changes, lastSampleMs: previousTime }
}

// Score every same-letter reference on its own to show within-letter spread.
// These distances are diagnostic only and never change the evaluation bank.
function consistency(test, bank, method) {
  return bank.filter(r => r.letter === test.letter).map(r => ({
    recordingId: r.recordingId,
    distance: rankFreeMatches(test.samples, buildReferenceMatrices([r]))[method]?.best?.distance ?? null,
  }))
}

export function evaluate(records) {
  const results = Object.fromEntries(methods.map(key => [key,
    { target: summary(), replay: summary(), clipsWithHit: 0, clipsWithWrongConfirmation: 0 }]))
  const folds = []
  for (const test of records) {
    const { bank, eligible, excluded } = splitFold(records, test)
    const fold = { letter: test.letter, recordingId: test.recordingId, excluded, references: bank.length }
    folds.push(fold)
    if (!eligible) {
      fold.skipped = 'No independent same-letter reference'
      continue
    }
    const matrices = buildReferenceMatrices(bank)
    const target = rankFreeMatches(test.samples, matrices)
    for (const method of methods) {
      const stats = results[method]
      const rank = target[method]
      const prediction = method === 'joints' && rank?.best ? target.candidate ?? 'unsure' : decision(rank)
      add(stats.target, test.letter, prediction, rank)
      const playback = replay(test, matrices, method, stats.replay)
      if (playback.firstHitMs !== null) stats.clipsWithHit++
      if (playback.incorrect) stats.clipsWithWrongConfirmation++
      fold[method] = { prediction, rank, sameLetter: consistency(test, bank, method), replay: playback }
    }
  }
  return { results, folds }
}

// Decline a direct comparison if the underlying evaluation data changed.
export function compareReports(current, baseline) {
  if (current.dataset !== baseline.dataset || current.schemaVersion !== baseline.schemaVersion) return null
  const changes = {}
  for (const method of methods) {
    const before = baseline.results[method], after = current.results[method]
    const changedTargets = current.folds.flatMap((fold, i) => {
      const previous = baseline.folds[i][method]?.prediction
      const next = fold[method]?.prediction
      return previous === next ? [] : [{ recordingId: fold.recordingId, expected: fold.letter, previous, next }]
    })
    // Clip-level wins can hide a regression on a different letter. Keep the
    // individual gains and losses alongside the net counts.
    const changedReplays = current.folds.flatMap((fold, i) => {
      if (fold.skipped) return []
      const previous = baseline.folds[i][method].replay
      const next = fold[method].replay
      if (previous.firstHitMs === next.firstHitMs && previous.correct === next.correct &&
          previous.incorrect === next.incorrect && previous.losses === next.losses) return []
      return [{ recordingId: fold.recordingId, expected: fold.letter,
        firstHitMs: [previous.firstHitMs, next.firstHitMs], correct: next.correct - previous.correct,
        incorrect: next.incorrect - previous.incorrect, losses: next.losses - previous.losses }]
    })
    changes[method] = { correctTargets: after.target.correct - before.target.correct,
      incorrectTargets: after.target.incorrect - before.target.incorrect,
      clipsWithHit: after.clipsWithHit - before.clipsWithHit,
      clipsWithWrongConfirmation: after.clipsWithWrongConfirmation - before.clipsWithWrongConfirmation,
      changedTargets, changedReplays }
  }
  return changes
}
