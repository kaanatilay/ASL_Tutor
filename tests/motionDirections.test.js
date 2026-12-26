import test from 'node:test'
import assert from 'node:assert/strict'
import { measureMotionDirections } from '../src/motionDirections.js'
import { track } from './motionTrackFixture.js'

test('image headings and signed turns across target boundaries', () => {
  const input = track([[0,0],[1,0],[1,1],[2,1],[1,1]], [0,50,200])
  const result = measureMotionDirections(input)
  for (let i = 0; i < 21; i++) {
    const points = result.runs[0].steps.map(s => s.landmarks[i])
    assert.deepEqual(points.map(p => p.degrees), [0,90,0,180])
    assert.deepEqual(points.map(p => p.turnDegrees), [null,90,-90,180])
    assert.equal(result.gesture.landmarks[i].degrees, 45)
    assert.equal(result.intervals[1].landmarks[i].degrees, 90)
  }
})

test('wrap around the negative x axis takes the short turn in either direction', () => {
  const input = track([[0,0],[-1,1],[-2,0],[-3,1]], [0,150])
  const { runs } = measureMotionDirections(input)
  assert.deepEqual(runs[0].steps.map(s => s.landmarks[0].turnDegrees), [null,90,-90])
})

test('holds and experimental short steps break turns per landmark', () => {
  const input = track([[0,0],[1,0],[1,.5],[2,.5],[2,.5],[2,2]], [0,50,100,250])
  const { runs, intervals } = measureMotionDirections(input, 1)
  const steps = runs[0].steps
  assert.deepEqual(steps.map(s => s.landmarks[0].turnDegrees), Array(5).fill(null))
  assert.equal(steps[1].landmarks[1].turnDegrees, 90)
  assert.equal(steps[3].landmarks[0].status, 'stationary')
  assert.equal(intervals[1].landmarks[0].status, 'short')
  assert.equal(measureMotionDirections(input).intervals[1].landmarks[0].degrees, 90)
  for (const floor of [-1, NaN, Infinity]) assert.throws(() => measureMotionDirections(input, floor), RangeError)
})

test('gaps preserve net headings without creating steps or turns', () => {
  const input = track([[0,0],[1,0],null,[0,-1],[0,-2],null,[0,-3]], [0,25,100,300])
  const { runs, gesture, intervals } = measureMotionDirections(input)
  assert.equal(gesture.landmarks[0].degrees, -90)
  assert.deepEqual(runs.map(r => r.steps.length), [1,1,0])
  assert.equal(runs[1].steps[0].landmarks[0].turnDegrees, null)
  assert.ok(intervals.every(t => t.landmarks[0].status === 'unavailable'))
  assert.equal(measureMotionDirections({ ready: false }).gesture, null)
})
