import test from 'node:test'
import assert from 'node:assert/strict'
import { motionError, snakeCell } from '../src/motionMarks.js'

test('motion targets can coincide with boundaries but must advance in order', () => {
  assert.equal(motionError(1, [1, 2, 3], 3), '')
  assert.match(motionError(1, [2, null, 1], 3), /Target 3 must be after Target 1/)
  assert.match(motionError(1, [2, 2], 3), /after/)
  assert.match(motionError(1, [0], null), /within/)
  assert.match(motionError(null, [4], 3), /within/)
})

test('snake rows reverse at the edge and leave a connector between every pair', () => {
  for (const width of [1, 2, 3, 7]) {
    const cells = Array.from({ length: 32 }, (_, i) => snakeCell(i, width))
    assert.equal(new Set(cells.map(cell => JSON.stringify(cell))).size, cells.length)
    for (const [i, cell] of cells.slice(1).entries()) {
      assert.ok(cell.gridColumn >= 1 && cell.gridColumn <= 2 * width - 1)
      assert.equal(Math.abs(cell.gridRow - cells[i].gridRow) +
        Math.abs(cell.gridColumn - cells[i].gridColumn), 2)
    }
  }
})
