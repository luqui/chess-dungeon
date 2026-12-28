import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { RATINGS, loadMaia, smoothed } from '../maia.js'

const read = path => readFileSync(new URL(path, import.meta.url))
const reference = JSON.parse(read('maia-reference.json'))
// lc0 writes castling as the king taking its rook, and always names the piece in a promotion.
const CASTLING = { e1g1: 'e1h1', e1c1: 'e1a1', e8g8: 'e8h8', e8c8: 'e8a8' }

for (const [rating, positions] of Object.entries(reference)) {
  test(`Maia ${rating} gives the same probabilities as lc0`, async () => {
    const maia = await loadMaia(read(`../vendor/maia/maia-${rating}.pb.gz`))
    for (const { name, moves, policy } of positions) {
      const ours = maia(moves)
      assert.equal(Object.keys(ours).length, Object.keys(policy).length, name)
      for (const [uci, p] of Object.entries(ours)) {
        const expected = policy[uci] ?? policy[CASTLING[uci]]
        assert.ok(Math.abs(100 * p - expected) < 0.1, `${name}: ${uci} is ${(100 * p).toFixed(2)}, not ${expected}`)
      }
    }
  })
}

test('smoothed predictions are the mean of those at a rating and its neighbours, as far as there are any', async () => {
  const lines = []
  const predict = async (rating, line) => {
    lines.push(line)
    return { e2e4: rating / 2000, d2d4: 1 - rating / 2000 }
  }
  for (const [i, rating] of RATINGS.entries()) {
    const near = RATINGS.slice(Math.max(0, i - 1), i + 2)
    const mean = near.reduce((a, b) => a + b) / near.length / 2000
    const { e2e4, d2d4 } = await smoothed(predict)(rating, ['a2a3'])
    assert.ok(Math.abs(e2e4 - mean) < 1e-9, `${rating}: ${e2e4}`)
    assert.ok(Math.abs(e2e4 + d2d4 - 1) < 1e-9)
  }
  assert.ok(lines.every(line => line.join() === 'a2a3'))
})
