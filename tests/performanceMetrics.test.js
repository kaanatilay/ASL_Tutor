import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createMeter, createPerformanceRun } from '../src/performanceMetrics.js'

test('timings use real elapsed time and distinguish rejected matches from missing samples', () => {
  const meter = createMeter(0)
  meter.render()
  meter.detect(50, 10, true, false)
  meter.detect(100, 16, false, false)
  meter.match(2, false)
  const row = meter.sample(500)
  assert.equal(row.renderFps, 2)
  assert.equal(row.trackerFps, 4)
  assert.deepEqual(row.tracker, { meanMs: 13, maxMs: 16 })
  assert.equal(row.rightOnly, 1)
  assert.equal(row.noHands, 1)
  assert.equal(row.unsure, 1)
  assert.equal(meter.sample(1500).matcher.meanMs, null)
})

test('baseline gaps spanning reporting intervals are counted once', () => {
  const meter = createMeter(0)
  meter.detect(950, 1, true, false)
  assert.equal(meter.sample(1000).gaps, 0)
  meter.detect(1100, 2, true, false)
  meter.detect(1249, 3, true, false)
  const row = meter.sample(2000)
  assert.equal(row.gaps, 1)
  assert.equal(row.resetGaps, 0)
  assert.equal(row.longestGapMs, 150)
  assert.equal(meter.sample(3000).gaps, 0)
})

test('decision counts and long gaps reset without mutating earlier intervals', () => {
  const meter = createMeter(0)
  meter.detect(20, 5, true, false)
  meter.detect(270, 5, true, false)
  meter.decision('pending')
  const row = meter.sample(300)
  meter.decision('confirmed')
  assert.equal(row.resetGaps, 1)
  assert.equal(row.decisions.pending, 1)
  assert.equal(row.decisions.confirmed, 0)
  assert.equal(meter.sample(600).decisions.pending, 0)
})

// Reproduce the original on/off/on experiment, including partial intervals.
test('recording keeps live, paused and demo periods together without hidden time', () => {
  const run = createPerformanceRun()
  const settings = { cameraOn: true, freePractice: true, demoMode: false, paused: false }
  const first = run.begin(0, settings)
  first.detect(100, 10, true, false)
  run.flush(1000)
  run.flush(1300)
  const second = run.begin(1300, { ...settings, paused: true })
  second.detect(1410, 14, false, true)
  second.detect(1460, 16, true, true)
  run.flush(1750)
  run.begin(1750, { ...settings, demoMode: true }).render()
  run.flush(2500)
  run.begin(9000, settings).render()
  run.flush(9300)
  const report = run.report()
  assert.equal(report.elapsedMs, 2800)
  assert.deepEqual(report.intervals.map(r => r.mirror), [true, true, false, false, true])
  assert.equal(report.intervals[2].bothHands, 1)
  assert.equal(report.intervals[2].leftOnly, 1)
  assert.equal(report.intervals[3].mode, 'demo')
  assert.equal(report.intervals[4].startMs, 2500)
})

test('runs retain more than 300 intervals and stop exporting when reset to an empty run', () => {
  const run = createPerformanceRun()
  run.begin(0, { cameraOn: true, paused: false, freePractice: false, demoMode: false })
  for (let i = 1; i <= 310; i++) run.flush(i * 1000)
  assert.equal(run.status().count, 310)
  assert.equal(run.report().intervals[0].startMs, 0)
  assert.equal(createPerformanceRun().report().intervals.length, 0)
})
