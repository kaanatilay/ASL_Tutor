import assert from 'node:assert/strict'
import test from 'node:test'
import { parseSourceMp4, sourceRange } from '../src/sourceMp4.js'

// Irregularly spaced samples, with a new independently decodable frame at 160 ms.
const clip = { durationMs: 300, samples: [0, 64000, 97000, 160000, 240000].map((timestamp, i) =>
  ({ timestamp, type: i % 3 === 0 ? 'key' : 'delta' })) }

test('preserves the visible frame at Start and excludes the exact End', () => {
  assert.deepEqual(sourceRange(clip, 80, 160), { first: 1, from: 0, until: 3 })
  assert.deepEqual(sourceRange(clip, 97, 98), { first: 2, from: 0, until: 3 })
  assert.deepEqual(sourceRange(clip, 241, 300), { first: 4, from: 3, until: 5 })
})

test('rejects empty and invalid source intervals', () => {
  for (const start of [-1, NaN, 300, 301]) assert.throws(() => sourceRange(clip, start, 300))
  assert.throws(() => sourceRange(clip, 50, 50))
})

test('rejects unsupported, truncated and oversized boxes', () => {
  for (const data of [[], [0, 0], [0, 0, 0, 0], [255, 255, 255, 255, 1, 2, 3, 4]]) {
    assert.throws(() => parseSourceMp4(new Uint8Array(data)), /source MP4/)
  }
})
