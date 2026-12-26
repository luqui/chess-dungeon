import test from 'node:test'
import assert from 'node:assert/strict'
import { humanStyle, opponent, perfectStyle, pickWeighted } from '../opponent.js'
import { at, makeBook, seeded } from './fixture.js'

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
  const human = opponent(humanStyle(book, async moves => { asked.push(moves); return { c7c5: 0.4, e7e5: 0.6 } }))
  assert.equal(await human([], () => 0.5), 'e2e4')
  assert.deepEqual(asked, [])
  assert.equal(await human([{ uci: 'e2e4', key: at('e2e4') }], () => 0.5), 'e7e5')
  assert.deepEqual(asked, [['e2e4']])
})

test('the perfect opponent varies its theory without erring, and then plays the best move', async () => {
  const next = {}
  const book = makeBook({ e2e4: { cp: 30, games: 1, next }, d2d4: { cp: 25, games: 1, next }, g2g4: { cp: -120, games: 98, next } })
  const perfect = opponent(perfectStyle(book, { lines: async key => [{ uci: key === at('e2e4') ? 'e7e5' : 'none' }] }))
  const openings = new Set()
  for (let i = 0; i < 100; i++) openings.add(await perfect([], () => i / 100))
  assert.deepEqual([...openings].sort(), ['d2d4', 'e2e4'])
  assert.equal(await perfect([{ uci: 'e2e4', key: at('e2e4') }], () => 0), 'e7e5')
})

test('an opponent heads for given positions, but only by moves in its style', async () => {
  const style = async () => [{ uci: 'e2e4', weight: 90 }, { uci: 'd2d4', weight: 9 }, { uci: 'c2c4', weight: 1 }]
  const played = async toward => {
    const steered = opponent(style, new Set(toward))
    return new Set(await Promise.all(Array.from({ length: 200 }, (_, i) => steered([], () => i / 200))))
  }
  assert.deepEqual(await played([at('d2d4'), at('c2c4')]), new Set(['d2d4', 'c2c4']))
  assert.deepEqual(await played([at('g2g4')]), new Set(['e2e4', 'd2d4', 'c2c4']))
})

test('an opponent with less pull sometimes plays in its style instead, but could still get there', async () => {
  const style = async () => [{ uci: 'e2e4', weight: 3 }, { uci: 'd2d4', weight: 1 }]
  const share = async (pull, toward = [at('d2d4')]) => {
    const [random, n] = [seeded(7919), 4000]
    const played = await Promise.all(Array.from({ length: n }, () => opponent(style, new Set(toward), pull)([], random)))
    return played.filter(uci => uci === 'd2d4').length / n
  }
  for (const pull of [0, 0.5, 0.8, 1]) assert.ok(Math.abs(await share(pull) - (pull + (1 - pull) / 4)) < 0.03, `pull ${pull}`)
  assert.ok(Math.abs(await share(1, [at('g2g4')]) - 1 / 4) < 0.03, 'there is no pull to where it cannot go')
})
