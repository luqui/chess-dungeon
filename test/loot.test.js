import test from 'node:test'
import assert from 'node:assert/strict'
import { DIAMOND, pileOf } from '../loot.js'
import { GREAT, BRILLIANT, elosFor } from '../merit.js'

const gold = count => Array.from({ length: count }, (_, i) => elosFor(`room ${i}`, 1)).flat()

test('a pile has a piece for each loot, and only ever grows as loot is added', () => {
  let before = pileOf([])
  assert.deepEqual(before.pieces, [])
  for (let count = 1; count <= 600; count++) {
    const pile = pileOf(gold(count))
    assert.equal(pile.pieces.length, count)
    assert.deepEqual(pile.pieces.slice(0, -1), before.pieces, 'what lies there stays where it is')
    assert.ok(pile.width >= before.width && pile.height >= before.height)
    before = pile
  }
})

test('the size of a pile is in proportion to the loot, and it is wider than high', () => {
  const area = count => pileOf(gold(count)).width * pileOf(gold(count)).height
  for (const count of [50, 100, 250]) {
    const growth = area(2 * count) / area(count)
    assert.ok(growth > 1.4 && growth < 2.2, `${count}: ${growth}`)
    assert.ok(pileOf(gold(count)).width > 1.5 * pileOf(gold(count)).height)
  }
})

test('all kinds of pieces are mixed throughout a pile', () => {
  const { pieces } = pileOf(gold(500))
  for (let start = 0; start < 500; start += 100) {
    const pawns = pieces.slice(start, start + 100).filter(({ kind }) => kind === 'pawn').length
    assert.ok(pawns > 35 && pawns < 72, `${pawns} pawns in 100 from ${start}`)
  }
})

test('there is a diamond for each brilliant move, and for no other', () => {
  const merits = [BRILLIANT, GREAT, 1, BRILLIANT, GREAT]
  const { pieces } = pileOf(merits.flatMap((merit, i) => elosFor(`room ${i}`, merit)))
  assert.deepEqual(pieces.flatMap(({ kind }, i) => (kind === DIAMOND ? [i] : [])), [2, 8])
})
