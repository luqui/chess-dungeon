import test from 'node:test'
import assert from 'node:assert/strict'
import { MOST, STEP, dropped, multiplierOf, raised, towardNext } from '../combo.js'

const all = Array.from({ length: STEP * (MOST - 1) + 1 }, (_, points) => points)

test('every four points raise the multiplier by one, up to eight', () => {
  assert.deepEqual([0, 3, 4, 7, 8, 27, 28].map(multiplierOf), [1, 1, 2, 2, 3, 7, 8])
  for (const points of all) for (const by of [0, 1, 2, 3]) {
    const now = raised(points, by)
    assert.equal(now, Math.min(all.at(-1), points + by))
    assert.ok(multiplierOf(now) <= MOST)
    assert.equal(towardNext(points), multiplierOf(points) === MOST ? STEP : points - STEP * (multiplierOf(points) - 1))
  }
})

test('a mistake takes two off the multiplier, down to the start of that one, but never below one', () => {
  for (const points of all) {
    const now = dropped(points)
    assert.equal(multiplierOf(now), Math.max(1, multiplierOf(points) - 2))
    assert.equal(now % STEP, 0)
  }
})
