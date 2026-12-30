import test from 'node:test'
import assert from 'node:assert/strict'
import { MATE_CP } from '../engine.js'
import { duelOf } from '../duelview.js'
import { seeded } from './fixture.js'

const MOVES = 6

test('the bar is past the mark exactly if the edge is held, further the better it is, and past the middle if the refuting side is ahead', () => {
  for (let seed = 1; seed <= 500; seed++) {
    const random = seeded(seed * 7919)
    const within = (low, high) => Math.round(low + (high - low) * random())
    const before = within(-600, 100)
    const hold = before + within(50, 200)
    const first = hold + within(50, 500)
    const at = cp => duelOf({ before, evals: [first, 0, cp], hold, held: 1, moves: MOVES })
    const [cp, other] = [0, 0].map(() => (random() < 0.1 ? MATE_CP : within(before - 300, 900)))
    const { now, mark } = at(cp)
    assert.ok(now >= 0 && now <= 1 && mark > 0 && mark < 1, `seed ${seed}`)
    assert.equal(now >= mark, cp >= hold, `seed ${seed}`)
    assert.equal(now > 0.5, cp > 0, `seed ${seed}`)
    if (cp > other) assert.ok(now >= at(other).now, `seed ${seed}`)
    const opening = duelOf({ before, evals: [first], hold, held: 0, moves: MOVES })
    assert.ok(opening.from < opening.mark && opening.mark < opening.now, `seed ${seed}: the mistake went past the mark`)
  }
})

test('the arrow of the mistake is there until the first move, and once it is refuted only the moves that it took are counted', () => {
  const duel = more => duelOf({ before: 0, evals: [300, 280, 290, 270, 260], hold: 150, held: 2, moves: MOVES, ...more })
  assert.deepEqual([duel({ held: 0, evals: [300] }).isOpening, duel().isOpening], [true, false])
  assert.deepEqual([{}, { isSunk: true }, { done: true }, { done: true, held: 1 }].map(more => duel(more).count), [['2/6', ' moves'], ['2/6', ' moves'], ['2', ' moves'], ['1', ' move']])
})

test('a move shows at once, before it is answered', () => {
  const [before, after] = [[300], [300, 200]].map((evals, held) => duelOf({ before: 0, evals, hold: 150, held, moves: MOVES }))
  assert.ok(after.now < before.now)
})
