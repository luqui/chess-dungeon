import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { loadMaia } from '../maia.js'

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
