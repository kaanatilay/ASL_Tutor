import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clockText, findChange } from '../src/frameNavigation.js'

test('source clock rounds to milliseconds before crossing a minute', () => {
  assert.equal(clockText(59.9999), '01:00.000')
  assert.equal(clockText(3.535301), '00:03.535')
})

test('image search crosses a repeated image in either direction', async () => {
  // The current decoded image spans a wider interval than a 50 ms seek.
  const changed = time => time < .41 || time >= .54
  for (const direction of [-1, 1]) {
    const samples = []
    const result = await findChange(.47, 1, direction, time => {
      samples.push(time)
      return changed(time)
    })
    assert.equal(result, 'changed')
    assert.equal(changed(samples.at(-2)), false)
    assert.equal(changed(samples.at(-1)), true)
  }
})

test('search stops at either boundary and limits work during a still hold', async () => {
  const samples = []
  const still = time => { samples.push(time); return false }
  assert.equal(await findChange(.5, 1, 1, still), 'hold')
  assert.equal(samples.at(-1), .7)
  assert.equal(await findChange(.002, 1, -1, still), 'boundary')
  assert.equal(samples.at(-1), 0)
  assert.equal(await findChange(.999, 1, 1, still), 'boundary')
  assert.equal(samples.at(-1), 1)
  assert.equal(await findChange(0, 1, -1, assert.fail), 'boundary')
})
