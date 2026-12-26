import test from 'node:test'
import assert from 'node:assert/strict'
import { measureMotionTurns } from '../src/motionTurns.js'
import { track } from './motionTrackFixture.js'

// Mark only the ends so corner detection cannot rely on interior targets.
function profile(path, span) {
  const input = track(path, [0, (path.length - 1) * 50])
  return measureMotionTurns(input, span).runs[0].landmarks[0]
}

test('a corner keeps its angle across scales and uneven sampling, including a hold', () => {
  const path = [[-3,0],[-.3,0],[0,0],[0,0],[0,.2],[0,3]]
  for (const span of [.5,1]) {
    const points = profile(path, span)
    assert.deepEqual(points.filter(p => p.peak).map(p => p.index), [2])
    assert.equal(points[2].degrees, 90)
    assert.equal(points[2].curvature, Math.PI / (2 * span))
    assert.equal(points[0].degrees, null)
  }
})

test('a circular arc has approximately constant signed curvature at both scales', () => {
  // Radius two gives curvature magnitude 1/2. Trace counterclockwise on screen.
  const path = Array.from({ length: 201 }, (_, i) => [2*Math.cos(i/100), -2*Math.sin(i/100)])
  for (const span of [.25,.5]) {
    const points = profile(path, span)
    for (const p of points.slice(50,150)) assert.ok(Math.abs(p.curvature + .5) < .002)
  }
})

test('straight motion, a reversal and a collapsed chord remain distinct', () => {
  assert.equal(profile([[0,0],[1,0],[2,0]], 1)[1].degrees, 0)
  assert.equal(profile([[0,0],[1,0],[0,0]], 1)[1].degrees, 180)
  assert.equal(profile([[0,0],[1,0],[0,0],[2,0]], 2)[2].degrees, null)
})

test('a gap splits windows for every landmark, including singleton runs', () => {
  const input = track([[0,0],[1,0],null,[1,1]], [0,150])
  const { runs } = measureMotionTurns(input, .5)
  assert.equal(runs.length, 2)
  for (const run of runs) {
    assert.equal(run.landmarks.length, 21)
    assert.ok(run.landmarks.flat().every(p => p.degrees === null && !p.peak))
  }
  for (const span of [0,-1,Infinity,NaN]) assert.throws(() => measureMotionTurns(input, span), RangeError)
  assert.equal(measureMotionTurns({ ready: false }, 1).ready, false)
})
