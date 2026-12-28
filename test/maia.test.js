import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { maia } from './fixture.js'

const reference = JSON.parse(readFileSync(new URL('maia-reference.json', import.meta.url)))

test('Maia gives the same probabilities as its reference implementation, also when asked all at once', async () => {
  const answers = await Promise.all(reference.map(({ rating, moves }) => maia(rating, moves)))
  for (const [i, { name, rating, policy }] of reference.entries()) {
    assert.deepEqual(Object.keys(answers[i]).toSorted(), Object.keys(policy).toSorted(), name)
    for (const [uci, p] of Object.entries(answers[i])) {
      assert.ok(Math.abs(p - policy[uci]) < 0.001, `${name}, ${rating}: ${uci} is ${p}, not ${policy[uci]}`)
    }
  }
})

test('players of nearly the same rating play alike', async () => {
  for (const { name, moves } of reference.filter(({ rating }) => rating === reference[0].rating)) {
    let before = await maia(600, moves)
    for (let rating = 700; rating <= 2400; rating += 100) {
      const now = await maia(rating, moves)
      const shift = Object.keys(now).reduce((sum, uci) => sum + Math.abs(now[uci] - before[uci]), 0) / 2
      assert.ok(shift < 0.15, `${name}: ${shift} at ${rating}`)
      before = now
    }
  }
})
