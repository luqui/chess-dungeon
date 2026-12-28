import test from 'node:test'
import assert from 'node:assert/strict'
import { centipawns, winPercent } from '../book.js'
import { BEST, BRILLIANT, GOOD, meritOf } from '../merit.js'
import { seeded } from './fixture.js'

// Moves by how many points of expected score they lose, and how likely players are to play them.
const judge = (uci, moves, from = 50) => meritOf(uci,
  Object.entries(moves).map(([move, [loss]]) => ({ uci: move, cp: centipawns(from - loss) })),
  Object.fromEntries(Object.entries(moves).map(([move, [, chance]]) => [move, chance])))

test('moves deserve more the better they are, and the harder to find', () => {
  const cases = {
    'a recapture that nearly all would play': [GOOD, { a: [0, 0.9], b: [20, 0.1] }],
    'the best of several fair moves': [BEST, { a: [0, 0.4], b: [1.5, 0.6] }],
    'tied for best': [BEST, { b: [0, 0.3], a: [0.9, 0.3], c: [4, 0.4] }],
    'one of three that are as good, though most would go wrong': [GOOD, { a: [0, 0.1], b: [0.3, 0.1], c: [0.9, 0.1], d: [9, 0.7] }],
    'one of three that are as good, which few see': [BRILLIANT, { a: [0, 0.03], b: [0.3, 0.03], c: [0.9, 0.03], d: [9, 0.91] }],
    'one of many that are as good, so that most find one': [GOOD, { a: [0.5, 0.01], b: [0, 0.4], c: [0.2, 0.4], d: [9, 0.19] }],
    'close to the best': [GOOD, { b: [0, 0.3], a: [1.9, 0.5], c: [5, 0.2] }],
    'an edge given away': [0, { b: [0, 0.3], a: [2.1, 0.7] }],
    'the only move, which few see': [BRILLIANT, { a: [0, 0.05], b: [12, 0.8], c: [2.5, 0.15] }],
    'the only move, which some see': [BEST, { a: [0, 0.12], b: [12, 0.88] }],
    'rare, but the natural moves do no harm': [BEST, { a: [0, 0.05], b: [2.5, 0.95] }],
  }
  for (const [name, [merit, moves]] of Object.entries(cases)) assert.equal(judge('a', moves), merit, name)
})

test('a move that was not graded deserves nothing, and is taken to be wrong', () => {
  const moves = [{ uci: 'a', cp: 0 }]
  assert.equal(meritOf('b', moves, { a: 0.05, b: 0.95 }), 0)
  assert.equal(meritOf('a', moves, { a: 0.05, b: 0.95 }), BRILLIANT)
})

test('a better move never deserves less, nor does the same one where fewer would find it', () => {
  const random = seeded(7919)
  for (let i = 0; i < 2000; i++) {
    const uneven = Array.from({ length: 2 + Math.floor(random() * 6) }, () => ({ cp: Math.round(600 * random() ** 2) - 300, weight: random() ** 4 }))
    const total = uneven.reduce((sum, { weight }) => sum + weight, 0)
    const moves = uneven.map(({ cp }, n) => ({ uci: `${n}`, cp }))
    const chances = Object.fromEntries(uneven.map(({ weight }, n) => [n, weight / total]))
    const merits = [...moves].sort((a, b) => a.cp - b.cp).map(({ uci }) => meritOf(uci, moves, chances))
    assert.deepEqual(merits, [...merits].sort(), JSON.stringify({ moves, chances }))
    const [best] = [...moves].sort((a, b) => b.cp - a.cp)
    assert.ok(merits.at(-1) >= GOOD)
    const isTied = ({ cp }) => winPercent(best.cp) - winPercent(cp) <= 1
    const rarer = Object.fromEntries(moves.map(m => [m.uci, chances[m.uci] * (isTied(m) ? 0.5 : 1)]))
    const left = Object.values(rarer).reduce((a, b) => a + b, 0)
    if (moves.every(isTied)) continue
    const scaled = Object.fromEntries(Object.entries(rarer).map(([uci, p]) => [uci, p / left]))
    assert.ok(meritOf(best.uci, moves, scaled) >= merits.at(-1), JSON.stringify({ moves, chances }))
  }
})
