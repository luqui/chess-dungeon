import test from 'node:test'
import assert from 'node:assert/strict'
import { opponent, pickWeighted } from '../opponent.js'
import { at, seeded } from './fixture.js'

test('weighted choice follows the distribution', () => {
  const items = [1, 2, 0, 7]
  const n = 1000
  const tally = items.map(() => 0)
  for (let i = 0; i < n; i++) tally[items.indexOf(pickWeighted(items, x => x, () => (i + 0.5) / n))]++
  assert.deepEqual(tally, [100, 200, 0, 700])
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
