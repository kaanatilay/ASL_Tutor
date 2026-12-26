import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeMotion, normalizeMovement } from '../src/motionNormalization.js'
import { estimateMotionScales } from '../src/motionScale.js'
import { analyzeMotionIntervals } from '../src/motionIntervals.js'
import { analyzeMotionQuality } from '../src/motionQuality.js'
import { motionTrajectory } from '../src/motionTrajectory.js'

const video = { width: 800, height: 400, side: 'Right' }
const baseline = { ...video, method: 'open-hand', scale: 80 }

// Move the wrist and every finger together. Image x and y use different
// fractions for equal pixel displacements in this wide test video.
function track(zoom = 1, shift = 0, extent = 1) {
  const worldLandmarks = Array.from({ length: 21 }, () => ({ x: 0, y: .08, z: 0 }))
  worldLandmarks[0].y = 0
  worldLandmarks[5].x = .04
  worldLandmarks[17].x = -.04
  const frames = [0, 60, 100, 160].map((timestampMs, i) => {
    const landmarks = worldLandmarks.map(p => ({
      x: shift + zoom * (.2 + .1 * extent * i + p.x),
      y: shift + zoom * (.1 + .2 * extent * i + p.y), z: 0,
    }))
    return { timestampMs, hands: [{ worldLandmarks, landmarks, handedness: [{ categoryName: 'Right', score: .95 }] }] }
  })
  return { startMs: 10, endMs: 190, extraction: { timing: 'source' }, frames }
}

test('combined samples distinguish travel, palm rotation and finger articulation', () => {
  const data = track()
  // Rotate the local hand a quarter turn about the camera axis, then bend
  // only the index tip. Keep the wrist's image-plane travel unchanged.
  for (const frame of data.frames.slice(2)) {
    const hand = frame.hands[0]
    hand.worldLandmarks = hand.worldLandmarks.map(({ x, y, z }) => ({ x: -y, y: x, z }))
  }
  data.frames[3].hands[0].worldLandmarks[8].z = .04
  const original = structuredClone(data)
  const times = [25, 30, null, 100, 190]
  const combined = normalizeMotion(data, times, baseline)
  const [start, moved, turned, bent] = combined.samples
  assert.equal(start.handshape.length, 21)
  assert.notDeepEqual(start.points[0], moved.points[0])
  assert.deepEqual(start.handshape, moved.handshape)
  assert.deepEqual(start.palmOrientation, moved.palmOrientation)
  assert.notDeepEqual(moved.palmOrientation.xAxis, turned.palmOrientation.xAxis)
  for (const [i, point] of moved.handshape.entries()) {
    for (const axis of ['x', 'y', 'z']) {
      assert.ok(Math.abs(point[axis] - turned.handshape[i][axis]) < 1e-12)
    }
  }
  assert.deepEqual(turned.palmOrientation, bent.palmOrientation)
  assert.notDeepEqual(turned.handshape[8], bent.handshape[8])
  assert.deepEqual(combined.targets.map(t => t.sampleIndex), [0, 0, null, 2, 3])
  assert.deepEqual(data, original)
})

test('combined tracks keep gaps aligned and isolate invalid 2D and 3D measurements', () => {
  const data = track()
  data.frames[1].hands = []
  data.frames[2].hands[0].worldLandmarks = []
  data.frames[3].hands[0].landmarks[4].y = NaN
  const result = normalizeMotion(data, [25, 60, 100, 160], baseline)
  assert.deepEqual(result.samples.map(s => s.reason),
    [null, 'no-hand', 'missing-or-invalid-world-landmarks', 'invalid-image-points'])
  for (const sample of result.samples.slice(1)) {
    assert.deepEqual([sample.points, sample.handshape, sample.palmOrientation], [null, null, null])
  }
  assert.deepEqual(result.targets.map(t => t.sampleIndex), [0, null, null, null])
  assert.equal(normalizeMotion(data, [60, 160], baseline).reason, 'missing-origin')
})

test('scale choice only changes the movement channel', () => {
  const data = track()
  const times = [25, 160]
  const median = estimateMotionScales(data, times, video).median
  const a = normalizeMotion(data, times, baseline)
  const b = normalizeMotion(data, times, median)
  const withoutMovement = ({ points: _points, ...rest }) => rest
  assert.deepEqual(a.samples.map(withoutMovement), b.samples.map(withoutMovement))
  assert.notDeepEqual(a.samples.at(-1).points, b.samples.at(-1).points)
  assert.deepEqual(a.targets, b.targets)
})

test('keeps the visible initial frame, exact target times and all 21 image points', () => {
  const data = track()
  const original = structuredClone(data)
  const result = normalizeMovement(data, [25, 30, null, 100, 190], baseline)
  assert.deepEqual(result.targets.map(t => t.sampleIndex), [0, 0, null, 2, 3])
  assert.deepEqual(result.samples.map(s => s.sampleMs), [0, 60, 100, 160])
  assert.equal(result.samples[0].timeMs, 25)
  assert.equal(result.samples.at(-1).untilMs, 190)
  assert.deepEqual(result.samples[0].points[0], { x: 0, y: 0 })
  assert.ok(result.samples.every(s => s.points.length === 21))
  assert.deepEqual(data, original)
})

test('translation and uniform zoom cancel for both scale methods, real travel survives', () => {
  const times = [25, 160]
  for (const method of ['open-hand', 'motion-median']) {
    function run(zoom, shift, extent) {
      const data = track(zoom, shift, extent)
      const selected = method === 'open-hand' ? { ...baseline, scale: baseline.scale * zoom }
        : estimateMotionScales(data, times, video).median
      return normalizeMovement(data, times, selected).samples
    }
    const original = run(1, 0, 1)
    const moved = run(.7, .13, 1)
    const shorter = run(1, 0, .75)
    for (const [i, sample] of original.entries()) {
      for (const axis of ['x', 'y']) {
        sample.points.forEach((p, j) => assert.ok(Math.abs(p[axis] - moved[i].points[j][axis]) < 1e-10))
        assert.ok(Math.abs(.75 * sample.points[0][axis] - shorter[i].points[0][axis]) < 1e-10)
        if (method === 'open-hand') assert.ok(Math.abs(sample.points[0][axis] - i) < 1e-10)
      }
    }
  }
})

test('rejects missing origins, invalid scales and obsolete median windows', () => {
  const data = track()
  const median = estimateMotionScales(data, [25, 160], video).median
  assert.equal(normalizeMovement(data, [25, 100], median).reason, 'scale-interval-changed')
  assert.equal(normalizeMovement(data, [25, 160], null).reason, 'missing-scale')
  assert.equal(normalizeMovement(data, [25, 160], { ...baseline, scale: 0 }).reason, 'invalid-scale')
  assert.equal(normalizeMovement(data, [null, 60, 160], baseline).reason, 'missing-gesture-bounds')
  data.frames[0].hands = []
  assert.equal(normalizeMovement(data, [25, 160], baseline).reason, 'missing-origin')
})

test('preserves gaps and malformed detections without inventing target positions', () => {
  const data = track()
  data.frames[1].hands = []
  data.frames[2].hands[0].landmarks[8].x = NaN
  const result = normalizeMovement(data, [25, 65, 110, 160], baseline)
  assert.deepEqual(result.targets.map(t => t.sampleIndex), [0, null, null, 3])
  assert.deepEqual(result.samples.map(s => s.reason), [null, 'no-hand', 'invalid-image-points', null])
  assert.equal(result.samples[1].points, null)
  assert.equal(result.samples[2].points, null)
})

test('fixed-rate expiry retains an exact boundary mark followed by a gap', () => {
  const data = track()
  delete data.extraction
  data.startMs = 0
  data.frames.splice(1, 2)
  const times = [75, 76, 170]
  const { median } = estimateMotionScales(data, times, video)
  assert.equal(median.sampleCount, 2)
  const preview = motionTrajectory(data.frames, false, analyzeMotionQuality(data, times), 8)
  assert.deepEqual(preview.segments.map(s => s.map(p => p.sampleMs)), [[0], [160]])
  const result = normalizeMovement(data, times, median)
  assert.deepEqual(result.targets.map(t => t.sampleIndex), [0, null, 2])
  assert.equal(result.samples[1].reason, 'no-sample')
  assert.deepEqual(analyzeMotionIntervals(result).runs.map(r => r.stepCount), [0, 0])
  const ending = normalizeMovement(data, [0, 75], baseline)
  assert.equal(ending.samples.length, 1)
  assert.equal(analyzeMotionIntervals(ending).intervals[0].status, 'insufficient-samples')
})

test('continuous runs keep shared marks, unset slots and exact final samples distinct', () => {
  const result = normalizeMotion(track(), [25, 30, null, 100, 160], baseline)
  const { runs, intervals } = analyzeMotionIntervals(result)
  assert.deepEqual(runs, [{ firstIndex: 0, lastIndex: 3, stepCount: 3 }])
  assert.deepEqual(intervals.map(i => i.status), ['insufficient-samples', 'unset', 'unset', 'complete'])
  assert.deepEqual(intervals.map(i => i.durationMs), [5, null, null, 60])
  assert.equal(intervals[0].canMeasureDisplacement, false)
  assert.equal(result.samples.at(-1).untilMs, result.samples.at(-1).timeMs)
  assert.deepEqual(intervals[3], { fromTarget: 4, toTarget: 5, durationMs: 60,
    fromIndex: 2, toIndex: 3, status: 'complete', canMeasurePath: true, canMeasureDisplacement: true })
})

test('lost and uncertain detections break paths while preserving endpoint displacement', () => {
  const data = track()
  data.frames[1].hands = []
  data.frames[2].hands[0].handedness[0].score = .4
  const result = normalizeMotion(data, [25, 170], baseline)
  const { runs, intervals } = analyzeMotionIntervals(result)
  assert.deepEqual(runs.map(r => [r.firstIndex, r.lastIndex]), [[0, 0], [3, 3]])
  assert.equal(intervals[0].status, 'interrupted')
  assert.equal(intervals[0].canMeasureDisplacement, true)
  assert.equal(intervals[0].canMeasurePath, false)
  const marked = analyzeMotionIntervals(normalizeMotion(data, [25, 60, 100, 170], baseline))
  assert.ok(marked.intervals.every(i => i.status === 'missing-endpoint' && !i.canMeasureDisplacement))
  const failed = analyzeMotionIntervals(normalizeMotion(data, [60, 170], baseline))
  assert.equal(failed.reason, 'missing-origin')
  assert.deepEqual(failed.runs, [])
  assert.deepEqual(failed.intervals, [])
})

test('a stationary hand can have continuous tracking, but equal capture times cannot form a step', () => {
  const data = track(1, 0, 0)
  const result = normalizeMovement(data, [25, 60, 160], baseline)
  assert.ok(analyzeMotionIntervals(result).intervals.every(i => i.status === 'complete'))
  result.samples[1].sampleMs = result.samples[0].sampleMs
  const { runs, intervals } = analyzeMotionIntervals(result)
  assert.equal(runs[0].stepCount, 0)
  assert.equal(intervals[0].status, 'insufficient-samples')
})
