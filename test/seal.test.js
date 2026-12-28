import test from 'node:test'
import assert from 'node:assert/strict'
import { BRILLIANT, GOOD, GREAT } from '../merit.js'
import { SIZE, placeOfSeal, sealFor } from '../seal.js'

const squares = [...'abcdefgh'].flatMap(file => [...'12345678'].map(rank => file + rank))

test('a seal is whole on the board, and over a part of its own square, the same from either side', () => {
  for (const square of squares) for (const side of ['w', 'b']) {
    const { x, y } = placeOfSeal(square, side)
    const [column, row] = [square.charCodeAt(0) - 97, 8 - Number(square[1])].map(n => (side === 'w' ? n : 7 - n))
    for (const [at, cell] of [[x, column], [y, row]]) {
      assert.ok(at - SIZE / 2 >= 0 && at + SIZE / 2 <= 8, `${square} for ${side}`)
      assert.ok(Math.min(at + SIZE / 2, cell + 1) - Math.max(at - SIZE / 2, cell) >= SIZE / 2, `${square} for ${side}`)
    }
  }
  assert.equal(new Set(squares.map(square => Object.values(placeOfSeal(square, 'w')).join())).size, 64)
})

test('each merit has its own seal, and so has the book, which are dull if the move paid nothing', () => {
  const merits = { a2a3: GOOD, e2e4: GREAT, b7b8q: BRILLIANT }
  const [paid, unpaid] = [{ count: 1 }, { count: 0 }]
  const kinds = Object.keys(merits).map(uci => sealFor(uci, { merits, earned: paid }).kind)
  for (const uci of [...Object.keys(merits), 'h2h4']) {
    const { kind, isPaid } = sealFor(uci, { merits, earned: paid, isTheory: true })
    assert.deepEqual([kind, isPaid], ['book', true], 'a book move is one, whatever its merit')
  }
  assert.equal(new Set([...kinds, 'book']).size, 4)
  const best = Object.keys(merits).map(uci => sealFor(uci, { merits, isBest: true, earned: paid }).kind)
  assert.deepEqual(best, ['best', 'best', 'brilliant'], 'the best move is one, unless it is more')
  assert.equal(sealFor('h2h4', { merits, isBest: true, earned: null }), null, 'nothing is said of what most would find')
  assert.deepEqual(sealFor('b7b8q', { merits, earned: unpaid }), { square: 'b8', kind: 'brilliant', isPaid: false })
  assert.equal(sealFor('e2e4', { merits, earned: null }).isPaid, false)
  assert.equal(sealFor('e2e4', { merits: null, earned: null, isTheory: true }).kind, 'book')
  assert.equal(sealFor('h2h4', { merits, earned: null }), null, 'nothing is said of a move without merit')
  assert.equal(sealFor('e2e4', { merits: null, earned: null }), null, 'nor of one that nobody graded')
})
