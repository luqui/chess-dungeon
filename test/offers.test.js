import test from 'node:test'
import assert from 'node:assert/strict'
import { mayUse } from '../offers.js'

test('a paid feature takes a payment, a free one does not, and an unknown one is a mistake', () => {
  const offers = { map: 'free', atlas: 'paid' }
  const table = ['map', 'atlas'].map(feature => [false, true].map(hasPaid => mayUse(feature, { hasPaid, offers })))
  assert.deepEqual(table, [[true, true], [false, true]])
  assert.throws(() => mayUse('globe', { offers }), /no offer/)
})
