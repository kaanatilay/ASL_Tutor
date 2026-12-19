import test from 'node:test'
import assert from 'node:assert/strict'
import { createRecognitionSession, REST, UNKNOWN } from '../src/recognitionSession.js'

const refs = ['A', 'B'].map(letter => ({ letter, recordingId: 'rec-' + letter }))
function take() {
  const session = createRecognitionSession()
  session.select('A', 0)
  session.start(100, refs, .15)
  return session
}

test('switching labels pauses, resuming creates a take and excludes paused time', () => {
  const run = take()
  run.record(150, { candidate: 'A' }, { state: 'confirmed' })
  run.select('B', 200)
  run.record(220, { candidate: 'B' }, { state: 'confirmed' })
  assert.equal(run.status(900).elapsedMs, 100)
  const first = run.exportJson()
  run.start(1000, refs, .15)
  assert.equal(run.exportJson(), null)
  run.changeCutoff(.2, 1020)
  run.record(1050, { candidate: 'A' }, { state: 'confirmed' })
  run.pause(1100)
  run.start(1200, refs, .2)
  run.record(1280, { candidate: 'B' }, { state: 'confirmed' })
  run.pause(1300)
  const report = JSON.parse(run.exportJson())
  assert.equal(JSON.parse(first).segments.length, 1)
  assert.equal(report.durationMs, 300)
  assert.deepEqual(report.observations.map(o => [o.target, o.elapsedMs, o.jointCutoff]),
    [['A', 50, .15], ['B', 150, .2], ['B', 280, .2]])
  assert.equal(report.byTarget.B.attempts, 2)
  assert.equal(report.byTarget.B.confusions.A, 1)
  assert.equal(report.byTarget.B.firstHitTotalMs, 80)
  assert.equal(report.letters.hits, 2)
  assert.equal(report.letters.losses, 0)
})

test('raw outcomes remain separate from the held overlay and missing observations', () => {
  const run = take()
  const joints = { best: { letter: 'B', distance: .2 }, runnerUp: { letter: 'A', distance: .21 }, withinLimit: false }
  run.record(120, { candidate: 'A' }, { state: 'confirmed' })
  run.record(160, { label: 'A', joints }, { state: 'unsure', held: true })
  for (const state of ['pending', 'collecting', 'missing', 'interrupted', 'unavailable']) run.record(200, {}, { state })
  run.pause(300)
  const { letters, observations } = JSON.parse(run.exportJson())
  assert.equal(letters.losses, 1)
  assert.equal(letters.unsure, 1)
  assert.equal(letters.correct, 1)
  assert.equal(letters.unavailable, 3)
  assert.equal(observations[1].joints.runnerUp.distance, .21)
  assert.equal(observations[1].prediction, null)
})

test('unknown rejections and rest are excluded from letter totals', () => {
  const run = createRecognitionSession()
  assert.equal(run.exportJson(), null)
  for (const target of [UNKNOWN, REST]) {
    run.select(target, 0)
    run.start(0, refs, .15)
    run.record(30, {}, { state: 'unsure' })
    run.record(60, { candidate: 'A' }, { state: 'confirmed' })
    run.pause(100)
  }
  const report = JSON.parse(run.exportJson())
  assert.equal(report.letters.updates, 0)
  assert.equal(report.byTarget[UNKNOWN].correct, 1)
  assert.equal(report.byTarget[UNKNOWN].incorrect, 1)
  assert.equal(report.observations.at(-1).outcome, 'excluded')
  assert.equal(report.byTarget[REST].incorrect, 0)
})

test('no take starts with a missing label or a removed reference', () => {
  const run = createRecognitionSession()
  run.start(0, refs, .15)
  run.select('Z', 10)
  run.start(20, refs, .15)
  assert.equal(run.status(40).takes, 0)
})
