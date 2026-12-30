// Checks the shipped book.json, so a bad rebuild cannot be committed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Book, START, applyUci, historyOf, winPercent } from '../book.js'
import { givesAway, goodOptions } from '../judgement.js'
import { at } from './fixture.js'

const book = new Book(JSON.parse(readFileSync(new URL('../book.json', import.meta.url))))

test('a line is named by the last opening on it, and has no name just when it was never in the book', () => {
  const [e4, a5, a4] = [['e2e4'], ['e2e4', 'a7a5'], ['a2a4']].map(line => historyOf(line).map(h => h.key))
  assert.deepEqual([[], e4, a5, a4].map(keys => book.nameOf(keys)), [null, "King's Pawn Game", "King's Pawn Game", null])
  for (const { uci } of book.theory(START)) assert.ok(book.nameOf([applyUci(START, uci).key]), uci)
})
const keys = Object.keys(book.positions)

test('every move is legal, and leads into the book exactly when it has games', () => {
  const reached = new Set([START])
  for (const key of keys) {
    for (const { uci, games } of book.moves(key)) {
      const child = applyUci(key, uci).key
      if (games) reached.add(child)
      assert.equal(games > 0, book.has(child), `${key} ${uci}`)
    }
  }
  assert.deepEqual(keys.filter(key => !reached.has(key)), [], 'every position is reachable')
})

test('known openings get the expected verdicts', () => {
  const pawn = 100
  const isMistake = (line, uci) => {
    const key = at(...line)
    return givesAway(winPercent(book.best(key)), book.moves(key).find(m => m.uci === uci).cp, pawn)
  }
  for (const uci of ['e2e4', 'd2d4', 'c2c4', 'g1f3']) assert.ok(!isMistake([], uci), uci)
  for (const uci of ['e7e5', 'c7c5', 'e7e6', 'c7c6']) assert.ok(!isMistake(['e2e4'], uci), uci)
  assert.ok(isMistake([], 'g2g4'), 'Grob')
  assert.ok(isMistake(['e2e4', 'e7e5', 'g1f3'], 'f7f6'), 'Damiano')
  assert.ok(goodOptions(book, START, pawn).length >= 5)
})
