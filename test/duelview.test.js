import test from 'node:test'
import assert from 'node:assert/strict'
import { MATE_CP } from '../engine.js'
import { duelOf } from '../duelview.js'
import { seeded } from './fixture.js'

const MOVES = 6

test('a column is above the line exactly if the edge is held, higher the better it is, and at the middle where the sides are even', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const random = seeded(seed * 7919)
    const within = (low, high) => Math.round(low + (high - low) * random())
    const before = within(-600, 100)
    const hold = before + within(50, 200)
    const held = within(0, MOVES)
    const evals = [hold + within(50, 500), ...Array.from({ length: 2 * held }, () => (random() < 0.1 ? MATE_CP : within(before - 300, 900)))]
    const { gift, line, slots } = duelOf({ before, evals, hold, held, moves: MOVES })
    assert.ok(0 <= gift.from && gift.from < line && line < gift.to && gift.to <= 1, `seed ${seed}`)
    assert.deepEqual([gift.from > 0.5, gift.to > 0.5], [before > 0, evals[0] > 0], `seed ${seed}`)
    const columns = slots.slice(0, held).map(({ height }, i) => ({ height, cp: evals[2 * i + 2] }))
    for (const { height, cp } of columns) {
      assert.ok(height >= 0 && height <= 1, `seed ${seed}`)
      assert.equal(height >= line, cp >= hold, `seed ${seed}`)
      for (const other of columns) if (other.cp > cp) assert.ok(other.height >= height, `seed ${seed}`)
    }
  }
})

test('each slot tells whether its move was made, is next, or is not needed', () => {
  const states = more => duelOf({ before: 0, evals: [300, 280, 290, 270, 260], hold: 150, held: 2, moves: 4, ...more }).slots.map(({ state }) => state)
  assert.deepEqual(states(), ['held', 'held', 'next', 'open'])
  assert.deepEqual(states({ isSunk: true }), ['held', 'lost', 'open', 'open'])
  assert.deepEqual(states({ done: true }), ['held', 'held', 'spared', 'spared'])
})

test('a move shows at once, before it is answered', () => {
  const { slots } = duelOf({ before: 0, evals: [300, 280], hold: 150, held: 1, moves: 2 })
  assert.ok(slots[0].height > 0)
})
