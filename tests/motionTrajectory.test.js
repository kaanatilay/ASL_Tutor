import test from 'node:test'
import assert from 'node:assert/strict'
import { motionTrajectory } from '../src/motionTrajectory.js'
import { drawTrajectory } from '../src/drawTrajectory.js'

// Irregular frame onsets include an image already visible at the first mark.
const frames = [5, 30, 50, 90, 110, 130].map(timestampMs => ({
  timestampMs, hands: timestampMs === 50 ? [] : [{ landmarks: [{ x: (timestampMs + 10) / 200, y: .3 }] }],
}))
const report = {
  motion: { startMs: 20, endMs: 110 },
  spans: frames.map(({ timestampMs, hands }, i) => ({
    startMs: timestampMs, endMs: frames[i + 1]?.timestampMs ?? 160,
    status: !hands.length ? 'missing' : timestampMs === 90 ? 'uncertain' : 'usable',
  })),
  targets: [{ status: 'usable', timeMs: 20 }, { status: 'unset', timeMs: null },
    { status: 'missing', timeMs: 55 }, { status: 'usable', timeMs: 110 }],
}

test('clips source frames to marks, splitting at missing and uncertain spans without renumbering', () => {
  const { segments, markers } = motionTrajectory(frames, true, report, 0)
  assert.deepEqual(segments.map(s => s.map(p => p.timeMs)), [[20, 30], [110]])
  assert.deepEqual(markers.map(p => [p.number, p.sampleMs]), [[1, 5], [4, 110]])
  assert.equal(segments[0][0].x, .075)
})

test('one usable mark can be inspected without drawing an unmarked interval', () => {
  const one = { ...report, motion: null, targets: report.targets.slice(0, 2) }
  const { segments, markers } = motionTrajectory(frames, true, one, 0)
  assert.equal(segments.length, 0)
  assert.equal(markers.length, 1)
})

test('edge badges stay inside the letterboxed image and point to the measured wrist', () => {
  const anchors = [], badges = []
  const context = { save() {}, restore() {}, beginPath() {}, stroke() {}, fill() {}, fillText() {},
    moveTo(x, y) { anchors.push([x, y]) }, lineTo() {}, arc(x, y) { badges.push([x, y]) } }
  const markers = [1, 2].map(number => ({ number, timeMs: number, x: .5, y: 1.02 }))
  drawTrajectory({ context, offsetX: 20, offsetY: 30, imageWidth: 200, imageHeight: 100 },
    { markers }, { markers: true, mode: 'complete' }, 0)
  assert.deepEqual(anchors, [[120, 132], [120, 132]])
  assert.deepEqual(badges, [[120, 117], [148, 117]])
})

test('progressive drawing follows backward seeks and independent switches', () => {
  const path = motionTrajectory(frames, true, report, 0)
  // Capture canvas commands after applying the video scale and letterbox offset.
  function render(time, mode, markers = true, showPath = true) {
    const calls = []
    const context = { save() {}, restore() {}, beginPath() {}, stroke() {}, fill() {}, arc() {},
      moveTo(x) { calls.push(Math.round(x)) },
      lineTo() {}, fillText(n) { calls.push('T' + n) } }
    drawTrajectory({ context, offsetX: 10, offsetY: 0, imageWidth: 200, imageHeight: 100 },
      path, { mode, markers, path: showPath }, time)
    return calls
  }
  assert.deepEqual(render(10, 'complete'), [25, 130, 'T1', 'T4'])
  assert.deepEqual(render(110, 'progressive'), [25, 130, 'T1', 'T4'])
  assert.deepEqual(render(80, 'progressive'), [25, 'T1'])
  assert.deepEqual(render(10, 'progressive'), [])
  assert.deepEqual(render(110, 'complete', false), [25, 130])
  assert.deepEqual(render(110, 'complete', true, false), ['T1', 'T4'])
})
