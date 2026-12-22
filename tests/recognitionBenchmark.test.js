import assert from 'node:assert/strict'
import test from 'node:test'
import { compareReports, decision, evaluate, splitFold } from '../tools/recognitionBenchmark.js'
import { generateRecordingFeatures } from '../src/recordingFeatures.js'

// Synthetic holds keep these tests independent of the ignored recording library.
function clip(recordingId, letter = 'A', hash = recordingId) {
  const points = Array.from({ length: 21 }, (_, i) => ({ x: i * .003, y: i ? .06 + i * .002 : 0, z: i * .001 }))
  const hand = { landmarks: points, worldLandmarks: points, handedness: [{ categoryName: 'Right', score: .99 }] }
  const frames = Array.from({ length: 20 }, (_, i) => ({ timestampMs: 1000 + i * 50, hands: [hand] }))
  const features = generateRecordingFeatures({ letter, pose: 1.5, frames })
  return { recordingId, letter, hash, frames, samples: features.samples, startMs: 1000,
    joints: features.jointVector.values, pose: features.poseVector.values }
}

test('exclude all copies of a source across letters and report unsupported folds', () => {
  const a = clip('1'), duplicate = clip('2', 'B', '1'), other = clip('3', 'B')
  const fold = splitFold([a, duplicate, other], a)
  assert.deepEqual(fold.excluded, ['1', '2'])
  assert.equal(fold.eligible, false)
  const report = evaluate([a, duplicate, other])
  assert.ok(report.folds[0].skipped)
  assert.equal(report.results.joints.target.total, 2)
})

test('cold replay requires presence, sample span and confirmation independently for each fold', () => {
  const records = [clip('1'), clip('2')]
  const report = evaluate(records)
  for (const method of ['joints', 'pose']) {
    assert.equal(report.results[method].target.correct, 2)
    assert.equal(report.results[method].clipsWithHit, 2)
    for (const fold of report.folds) {
      assert.equal(fold[method].replay.firstHitMs, 450)
      assert.equal(fold[method].replay.total, 20)
      assert.equal(fold[method].sameLetter.length, 1)
      assert.equal(fold[method].sameLetter[0].distance, 0)
    }
  }
  assert.deepEqual(evaluate(records), report)
})

test('ties remain unsure, separate from missing data and incorrect matches', () => {
  const records = [clip('1'), clip('2'), clip('3', 'B'), clip('4', 'B')]
  const report = evaluate(records)
  assert.equal(report.results.joints.target.matrix.A.unsure, 2)
  assert.equal(report.results.joints.target.incorrect, 0)
  assert.equal(report.results.pose.clipsWithHit, 0)
  assert.equal(decision(null), 'unavailable')
  assert.equal(decision({ best: { letter: 'A' }, withinLimit: false }), 'unsure')
})

test('real time gaps reset replay evidence and prevent early confirmation', () => {
  const a = clip('1')
  a.frames.slice(9).forEach(frame => { frame.timestampMs += 300 })
  const replay = evaluate([a, clip('2')]).folds[0].joints.replay
  assert.ok(replay.changes.some(change => change.state === 'interrupted'))
  assert.equal(replay.firstHitMs, 1100)
})

test('baseline reports detect changed decisions and refuse mismatched input sets', () => {
  const baseline = { ...evaluate([clip('1'), clip('2')]), dataset: 'original', schemaVersion: 1 }
  const latest = structuredClone(baseline)
  latest.folds[0].joints.prediction = 'unsure'
  latest.results.joints.target.correct--
  const delta = compareReports(latest, baseline)
  assert.equal(delta.joints.correctTargets, -1)
  assert.equal(delta.joints.changedTargets[0].recordingId, '1')
  latest.dataset = 'new'
  assert.equal(compareReports(latest, baseline), null)
})
