import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createFrameTracker } from '../src/frameTracker.js'
import { createMeter } from '../src/performanceMetrics.js'

// Simulate delayed worker replies independently of actual hardware speed.
function session(options = {}) {
  const sent = [], paths = [], results = []
  const worker = { postMessage: data => sent.push(data.timestamp), terminate() {} }
  const tracker = createFrameTracker({
    makeWorker: () => worker, capture: async () => ({}),
    onReady: path => paths.push(path), onResult: value => results.push(value),
    onError: assert.fail, ...options,
  })
  tracker.start()
  worker.onmessage?.({ data: { ready: true } })
  return { tracker, worker, sent, paths, results }
}
const settle = () => new Promise(resolve => setImmediate(resolve))

test('fresh frames can run less than 50 ms apart without duplicate requests', async () => {
  const { tracker, worker, sent } = session()
  assert.equal(tracker.frame({}, 1, 10), 'submitted')
  assert.equal(tracker.frame({}, 1, 20), undefined)
  await settle()
  worker.onmessage({ data: { result: {} } })
  assert.equal(tracker.frame({}, 1, 25), undefined)
  tracker.frame({}, 3, 40)
  await settle()
  tracker.stop()
  assert.deepEqual(sent, [10, 40])
})

test('only the latest busy frame is copied immediately after a result', async () => {
  const copied = []
  const { tracker, worker } = session({ capture: async video => { copied.push(video); return {} } })
  tracker.frame('first', 1, 1)
  assert.equal(tracker.frame('second', 2, 2), 'waiting')
  assert.equal(tracker.frame('third', 3, 3), 'skipped')
  await settle()
  assert.deepEqual(copied, ['first'])
  worker.onmessage({ data: { result: {} } })
  await settle()
  assert.deepEqual(copied, ['first', 'third'])
  assert.equal(tracker.frame('third', 3, 4), undefined)
  tracker.stop()
})

test('GPU processing failure retries CPU before main and ignores late responses', async () => {
  const workers = {}
  const { tracker, paths, results } = session({
    makeWorker: backend => (workers[backend] = { terminate() {} }),
    loadFallback: async () => ({ detectForVideo: () => 'local', close() {} }),
  })
  workers.GPU.onmessage({ data: { ready: true } })
  workers.GPU.onmessage({ data: { failed: true } })
  workers.CPU.onmessage({ data: { ready: true } })
  workers.GPU.onmessage({ data: { result: 'late' } })
  workers.CPU.onerror()
  await settle()
  tracker.frame({}, 1, performance.now())
  tracker.stop()
  assert.deepEqual(paths, ['worker', 'worker', 'main'])
  assert.deepEqual(results, ['local'])
})

test('without worker support tracking starts on the main thread', async () => {
  const { tracker, paths, results } = session({
    makeWorker: null,
    loadFallback: async () => ({ detectForVideo: () => 'local', close() {} }),
  })
  await settle()
  tracker.frame({}, 1, performance.now())
  tracker.stop()
  assert.deepEqual(paths, ['main'])
  assert.deepEqual(results, ['local'])
})

test('camera shutdown releases a bitmap still being captured', async () => {
  let closed = false
  const { tracker, sent } = session({ capture: async () => ({ close() { closed = true } }) })
  tracker.frame({}, 1, 10)
  tracker.stop()
  await settle()
  assert.ok(closed)
  assert.deepEqual(sent, [])
})

test('diagnostics distinguish observed frames, skipped work and delivery delay', () => {
  const meter = createMeter(0)
  meter.frame(false)
  meter.frame(true)
  meter.detect(80, 50, true, false, 70, 'worker')
  meter.ui(22)
  meter.windowSize(3)
  meter.windowSize(4)
  const row = meter.sample(500)
  assert.deepEqual([row.path, row.observedFps, row.skipped, row.resultDelay.meanMs,
    row.uiGap.maxMs, row.meanSamples], ['worker', 4, 1, 70, 22, 3.5])
  assert.equal(meter.sample(1000).meanSamples, null)
})
