import test from 'node:test'
import assert from 'node:assert/strict'
import { pileOf } from '../loot.js'

test('a pile has a piece for each loot, and only ever grows as loot is added', () => {
  let before = pileOf(0)
  assert.deepEqual(before.pieces, [])
  for (let count = 1; count <= 600; count++) {
    const pile = pileOf(count)
    assert.equal(pile.pieces.length, count)
    assert.deepEqual(pile.pieces.slice(0, -1), before.pieces, 'what lies there stays where it is')
    assert.ok(pile.width >= before.width && pile.height >= before.height)
    before = pile
  }
})

test('the size of a pile is in proportion to the loot, and it is wider than high', () => {
  const area = count => pileOf(count).width * pileOf(count).height
  for (const count of [50, 100, 250]) {
    const growth = area(2 * count) / area(count)
    assert.ok(growth > 1.4 && growth < 2.2, `${count}: ${growth}`)
    assert.ok(pileOf(count).width > 1.5 * pileOf(count).height)
  }
})

test('all kinds of pieces are mixed throughout a pile', () => {
  const { pieces } = pileOf(500)
  for (let start = 0; start < 500; start += 100) {
    const pawns = pieces.slice(start, start + 100).filter(({ kind }) => kind === 'pawn').length
    assert.ok(pawns > 35 && pawns < 72, `${pawns} pawns in 100 from ${start}`)
  }
})
