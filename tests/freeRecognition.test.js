import assert from 'node:assert/strict'
import { test } from 'node:test'
import { advanceFreeWindow, buildReferenceMatrices, createFreeSession, rankFreeMatches } from '../src/freeRecognition.js'
import { buildRecordingVectors } from '../src/recordingFeatures.js'

const points = Array.from({ length: 21 }, (_, i) => ({ x: i * .003, y: i === 0 ? 0 : .06 + i * .002, z: i * .001 }))
const samples = [{ points }]

test('both matchers rank distinct letters and joint ranking alone decides the result', () => {
  const { jointVector, poseVector } = buildRecordingVectors(samples)
  const first = { letter: 'A', recordingId: 'rec-00001', joints: jointVector.values, pose: poseVector.values }
  const second = { letter: 'A', recordingId: 'rec-00002', joints: first.joints, pose: first.pose }
  const other = { letter: 'B', recordingId: 'rec-00003',
    joints: first.joints.map(value => value + .25), pose: first.pose.map(value => value + .25) }
  const match = rankFreeMatches(samples, buildReferenceMatrices([first, second, other]))
  assert.equal(match.candidate, 'A')
  assert.equal(match.joints.runnerUp.letter, 'B')
  assert.equal(match.pose.runnerUp.letter, 'B')
  const tie = rankFreeMatches(samples, buildReferenceMatrices([first, { ...first, letter: 'B' }]))
  assert.equal(tie.candidate, null)
  assert.equal(tie.joints.closeRace, true)
  assert.equal(tie.joints.relativeGap, 0)
  assert.equal(tie.joints.minimumRelativeGap, .15)
  assert.equal(tie.joints.distanceLimit, .15)
  const tooFar = rankFreeMatches(samples, buildReferenceMatrices([other]))
  assert.equal(tooFar.candidate, null)
  assert.ok(tooFar.pose.best.distance > tooFar.pose.distanceLimit)
  assert.equal(tooFar.pose.relativeGap, null)
  const conflict = rankFreeMatches(samples, buildReferenceMatrices([
    { ...first, pose: other.pose }, { ...other, pose: first.pose },
  ]))
  assert.equal(conflict.joints.best.letter, 'A')
  assert.equal(conflict.pose.best.letter, 'B')
  assert.equal(conflict.candidate, 'A')
  const borderline = buildReferenceMatrices([{ ...first, joints: first.joints.map(value => value + .075) }, other])
  assert.equal(rankFreeMatches(samples, borderline, .12).candidate, null)
  assert.equal(rankFreeMatches(samples, borderline, .15).candidate, 'A')
  const collapsed = [{ points: points.map(() => ({ x: 0, y: 0, z: 0 })) }]
  const zeros = buildReferenceMatrices([{ ...first, joints: Array(63).fill(0) }])
  const withoutBackup = rankFreeMatches(collapsed, zeros)
  assert.equal(withoutBackup.pose, null)
  assert.equal(withoutBackup.candidate, 'A')
})

test('a live window ignores duplicate samples and clears missing or stale hands', () => {
  const hand = { worldLandmarks: points, landmarks: points, handedness: 'Right', score: .95, timestamp: 100 }
  const window = advanceFreeWindow([], hand, 100)
  assert.equal(window.length, 1)
  assert.equal(advanceFreeWindow(window, hand, 135).length, 1)
  assert.deepEqual(advanceFreeWindow(window, null, 135), [])
  assert.equal(advanceFreeWindow(window, hand, 349).length, 1)
  assert.deepEqual(advanceFreeWindow(window, hand, 350), [])
})

// Replay the same normalized geometry at different rates, using real ranking.
const at = timestamp => ({ worldLandmarks: points, landmarks: points, handedness: 'Right', score: .95, timestamp })
for (const fps of [8, 10, 12, 15, 20, 30, 60]) {
  test(`steady pose at ${fps} FPS requires 200 ms of evidence after eligibility`, () => {
    const vectors = buildRecordingVectors(advanceFreeWindow([], at(0), 0))
    const matrices = buildReferenceMatrices([{ letter: 'A', joints: vectors.jointVector.values, pose: vectors.poseVector.values }])
    const step = createFreeSession(window => rankFreeMatches(window, matrices))
    let first, confirmed
    for (let i = 0; i <= fps; i++) {
      const now = Math.round(i * 1000 / fps)
      const reading = step(at(now), now)
      if (reading.state === 'pending') first ??= now
      if (reading.state === 'confirmed') {
        assert.equal(reading.result.candidate, 'A')
        confirmed ??= now
      }
    }
    assert.ok(first >= 150)
    assert.ok(confirmed - first >= 200 && confirmed - first <= 201 + 1000 / fps)
  })
}

test('uncertainty, a new candidate, missing input and long gaps reset confirmation', () => {
  let candidate = 'A'
  const step = createFreeSession(() => ({ candidate }))
  const read = t => step(at(t), t).state
  assert.deepEqual([0, 100, 200, 399, 400].map(read), ['collecting', 'collecting', 'pending', 'pending', 'confirmed'])
  candidate = 'B'
  assert.equal(read(450), 'pending')
  candidate = null
  assert.equal(read(500), 'unsure')
  candidate = 'B'
  assert.equal(read(650), 'pending')
  assert.equal(read(750), 'pending')
  assert.equal(read(850), 'confirmed')
  assert.equal(read(1100), 'interrupted')
  assert.equal(step(null, 1110).state, 'interrupted')
  assert.equal(read(1120), 'collecting')
})
