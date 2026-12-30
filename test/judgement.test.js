import test from 'node:test'
import assert from 'node:assert/strict'
import { winPercent } from '../book.js'
import { givesAway } from '../judgement.js'

test('a mistake gives away the set amount since the high point', () => {
  const from = cp => winPercent(cp)
  assert.equal(givesAway(from(0), -200, 200), true)
  assert.equal(givesAway(from(0), -190, 200), false)
  assert.equal(givesAway(from(60), 0, 100), false, 'less than the set amount')
  assert.equal(givesAway(from(-90), -110, 100), false, 'crossing no line matters')
  assert.equal(givesAway(from(900), 700, 100), false, 'still winning')
  assert.equal(givesAway(from(900), 250, 200), false, 'still a big advantage')
  assert.equal(givesAway(from(300), 0, 200), true)
})
