import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { lootOf, sorted, tally } from '../loot.js'

const { positions } = JSON.parse(readFileSync(new URL('../book.json', import.meta.url)))

test('loot is spread as in a chess set, and each room always has the same', () => {
  const keys = Object.keys(positions)
  assert.deepEqual(keys.map(lootOf), keys.map(lootOf))
  const counts = Object.fromEntries(tally(keys))
  const shares = { queen: 1, rook: 2, bishop: 2, knight: 2, pawn: 8 }
  for (const [kind, share] of Object.entries(shares)) {
    const expected = keys.length * share / 15
    assert.ok(Math.abs(counts[kind] - expected) < 0.15 * expected, `${counts[kind]} of ${kind}, not ${expected}`)
  }
  assert.deepEqual(tally(keys).flatMap(([kind, n]) => Array(n).fill(kind)), sorted(keys))
})
