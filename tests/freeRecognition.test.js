import assert from 'node:assert/strict'
import { test } from 'node:test'
import { advanceFreeWindow, buildReferenceMatrices, rankFreeMatches } from '../src/freeRecognition.js'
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
  assert.deepEqual(advanceFreeWindow(window, hand, 300), [])
})
