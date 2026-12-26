import test from 'node:test'
import assert from 'node:assert/strict'
import { measureMotionProportions } from '../src/motionProportions.js'
import { track } from './motionTrackFixture.js'

test('interior extrema and traveled shares survive scaling, translation and retiming', () => {
  const path = [[0,0],[3,0],[3,4],[0,4],[0,0]]
  const input = track(path, [0,100,150,200])
  const changed = track(path.map(([x,y]) => [10 + 2*x, 9 + 2*y]), [0,100,150,200])
  for (const s of changed.samples) {
    s.timeMs *= 1.5
    s.sampleMs *= 1.5
    s.untilMs *= 1.5
  }
  for (const t of changed.targets) t.timeMs *= 1.5
  for (const [j, data] of [input, changed].entries()) {
    const { gesture, intervals } = measureMotionProportions(data)
    for (let i = 0; i < 21; i++) {
      const k = (i + 1) * (j + 1)
      assert.deepEqual(gesture.landmarks[i], {
        width: 3*k, height: 4*k, aspectRatio: .75, traveledDistance: 14*k,
      })
      assert.deepEqual(intervals.map(t => t.landmarks[i].pathShare), [.5, 3/14, 4/14])
      assert.equal(intervals[1].landmarks[i].aspectRatio, null)
      assert.equal(intervals[2].landmarks[i].aspectRatio, 0)
    }
  }
})

test('a hold has zero share on a moving path but no share on a stationary path', () => {
  for (const x of [0,1]) {
    const input = track([[0,0],[0,0],[x,0]], [0,50,100])
    const first = measureMotionProportions(input).intervals[0].landmarks[0]
    assert.equal(first.pathShare, x ? 0 : null)
    assert.equal(first.width, 0)
    assert.equal(first.aspectRatio, null)
  }
})

test('gaps withhold complete bounds and shares while preserving intact strokes', () => {
  const input = track([[0,0],[1,0],null,[4,2]], [0,50,150])
  const { gesture, intervals } = measureMotionProportions(input)
  assert.equal(gesture.landmarks[0].width, null)
  assert.equal(intervals[0].landmarks[0].width, 1)
  assert.equal(intervals[1].landmarks[0].height, null)
  assert.ok(intervals.every(t => t.landmarks[0].pathShare === null))
})

test('incomplete target partitions preserve whole bounds but omit shares', () => {
  for (const mark of [null,25]) {
    const input = track([[0,0],[1,0],[1,1]], [0,mark,50,100])
    const { gesture, intervals } = measureMotionProportions(input)
    assert.equal(gesture.landmarks[0].aspectRatio, 1)
    assert.equal(intervals[2].landmarks[0].pathShare, null)
  }
  assert.equal(measureMotionProportions({ ready: false }).gesture, null)
})
