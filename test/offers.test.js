import test from 'node:test'
import assert from 'node:assert/strict'
import { maySetOut, mayUse } from '../offers.js'
import { FREE_POSITIONS } from '../shop.js'

test('a paid feature takes a payment, a free one does not, and an unknown one is a mistake', () => {
  const offers = { map: 'free', atlas: 'paid' }
  const table = ['map', 'atlas'].map(feature => [false, true].map(hasPaid => mayUse(feature, { hasPaid, offers })))
  assert.deepEqual(table, [[true, true], [false, true]])
  assert.throws(() => mayUse('globe', { offers }), /no offer/)
})

test('the free game goes up to its limit, and the full one beyond', () => {
  const table = [0, FREE_POSITIONS - 1, FREE_POSITIONS, 10 * FREE_POSITIONS].map(positions => [false, true].map(hasPaid => maySetOut({ positions, hasPaid })))
  assert.deepEqual(table, [[true, true], [true, true], [false, true], [false, true]])
})
