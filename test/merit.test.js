import test from 'node:test'
import assert from 'node:assert/strict'
import { centipawns } from '../book.js'
import { BRILLIANT, GOOD, GREAT, bestOf, meritOf } from '../merit.js'
import { seeded } from './fixture.js'

const ADVANTAGE = 150
// Moves by how many points of expected score they lose, and how likely players are to play them.
const graded = (moves, from = 50) => Object.entries(moves).map(([uci, [loss]]) => ({ uci, cp: centipawns(from - loss) }))
const judge = (uci, moves) => meritOf(uci, graded(moves), Object.fromEntries(Object.entries(moves).map(([move, [, chance]]) => [move, chance])), ADVANTAGE)

test('moves deserve more the fewer players would do as well', () => {
  const cases = {
    'a recapture that nearly all would play': [0, { a: [0, 0.9], b: [20, 0.1] }],
    'the best move, which most would play': [GOOD, { a: [0, 0.65], b: [5, 0.35] }],
    'the best move, which some would play': [GREAT, { a: [0, 0.3], b: [5, 0.7] }],
    'the best move, which few would play': [BRILLIANT, { a: [0, 0.05], b: [5, 0.95] }],
    'one of several as good, which most find together': [0, { a: [0.5, 0.01], b: [0, 0.4], c: [0.2, 0.4], d: [9, 0.19] }],
    'one of several as good, which few find together': [BRILLIANT, { a: [0, 0.03], b: [0.3, 0.03], c: [0.9, 0.03], d: [9, 0.91] }],
    'not the best, but better than most': [GREAT, { a: [4, 0.03], b: [0, 0.03], c: [9, 0.94] }],
    'worse than most': [0, { a: [4, 0.2], b: [0, 0.8] }],
    'a mistake, though all make worse ones': [0, { a: [20, 0.05], b: [0, 0.01], c: [40, 0.94] }],
  }
  for (const [name, [merit, moves]] of Object.entries(cases)) assert.equal(judge('a', moves), merit, name)
})

test('a move that was not graded deserves nothing, and is taken to be wrong', () => {
  const moves = [{ uci: 'a', cp: 0 }]
  assert.equal(meritOf('b', moves, { a: 0.05, b: 0.95 }, ADVANTAGE), 0)
  assert.equal(meritOf('a', moves, { a: 0.05, b: 0.95 }, ADVANTAGE), BRILLIANT)
})

test('the best moves are those within a point of the best one', () => {
  assert.deepEqual(bestOf(graded({ a: [0.9, 0], b: [0, 0], c: [1.1, 0], d: [30, 0] })), ['a', 'b'])
})

test('a better move never deserves less, nor does the same one where fewer would find it', () => {
  const random = seeded(7919)
  const seen = new Set()
  for (let i = 0; i < 2000; i++) {
    const uneven = Array.from({ length: 2 + Math.floor(random() * 6) }, () => ({ cp: Math.round(600 * random() ** 2) - 300, weight: random() ** 4 }))
    const total = uneven.reduce((sum, { weight }) => sum + weight, 0)
    const moves = uneven.map(({ cp }, n) => ({ uci: `${n}`, cp })).sort((a, b) => a.cp - b.cp)
    const chances = Object.fromEntries(uneven.map(({ weight }, n) => [n, weight / total]))
    const merits = moves.map(({ uci }) => meritOf(uci, moves, chances, ADVANTAGE))
    merits.forEach(merit => seen.add(merit))
    const context = JSON.stringify({ moves, chances })
    assert.deepEqual(merits, [...merits].sort(), context)
    const best = bestOf(moves)
    const rarer = Object.fromEntries(moves.map(({ uci }) => [uci, chances[uci] * (best.includes(uci) ? 0.5 : 1)]))
    assert.ok(meritOf(moves.at(-1).uci, moves, rarer, ADVANTAGE) >= merits.at(-1), context)
  }
  assert.deepEqual([...seen].sort(), [0, GOOD, GREAT, BRILLIANT])
})
