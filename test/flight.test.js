import test from 'node:test'
import assert from 'node:assert/strict'
import { SPREAD_MS, departures } from '../flight.js'

test('things set off one after another, and many take no longer than the spread', () => {
  for (let count = 1; count <= 100; count++) {
    const delays = departures(count)
    assert.equal(delays.length, count)
    assert.ok(delays.every((delay, i) => !i || delay > delays[i - 1]))
    assert.ok(delays.at(-1) - delays[0] <= SPREAD_MS)
  }
})
