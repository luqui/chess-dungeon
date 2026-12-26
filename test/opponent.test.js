import test from 'node:test'
import assert from 'node:assert/strict'
import { humanOpponent, perfectOpponent, pickWeighted } from '../opponent.js'
import { at, makeBook } from './fixture.js'

test('weighted choice follows the distribution', () => {
  const items = [1, 2, 0, 7]
  const n = 1000
  const tally = items.map(() => 0)
  for (let i = 0; i < n; i++) tally[items.indexOf(pickWeighted(items, x => x, () => (i + 0.5) / n))]++
  assert.deepEqual(tally, [100, 200, 0, 700])
})

test('the opponent plays theory while there is some, and then as predicted from the whole game', async () => {
  const book = makeBook({ e2e4: { cp: 0, games: 1, next: {} } })
  const asked = []
  const opponent = humanOpponent(book, async moves => { asked.push(moves); return { c7c5: 0.4, e7e5: 0.6 } })
  assert.equal(await opponent([], () => 0.5), 'e2e4')
  assert.deepEqual(asked, [])
  assert.equal(await opponent([{ uci: 'e2e4', key: at('e2e4') }], () => 0.5), 'e7e5')
  assert.deepEqual(asked, [['e2e4']])
})

test('the perfect opponent varies its theory without erring, and then plays the best move', async () => {
  const next = {}
  const book = makeBook({ e2e4: { cp: 30, games: 1, next }, d2d4: { cp: 25, games: 1, next }, g2g4: { cp: -120, games: 98, next } })
  const opponent = perfectOpponent(book, { lines: async key => [{ uci: key === at('e2e4') ? 'e7e5' : 'none' }] })
  const openings = new Set()
  for (let i = 0; i < 100; i++) openings.add(await opponent([], () => i / 100))
  assert.deepEqual([...openings].sort(), ['d2d4', 'e2e4'])
  assert.equal(await opponent([{ uci: 'e2e4', key: at('e2e4') }], () => 0), 'e7e5')
})
