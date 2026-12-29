import test from 'node:test'
import assert from 'node:assert/strict'
import { remembered } from '../remembered.js'

test('a function is called once for the same arguments, also while it is busy, and again after it fails', async () => {
  const calls = []
  let isBroken = false
  const join = remembered(async (n, words) => {
    calls.push([n, ...words])
    if (isBroken) throw new Error('broken')
    return [n, ...words].join(' ')
  })
  assert.deepEqual(await Promise.all([join(1, ['a']), join(1, ['a']), join(2, ['a']), join(1, ['a', 'b'])]), ['1 a', '1 a', '2 a', '1 a b'])
  assert.equal(calls.length, 3)
  isBroken = true
  await assert.rejects(join(3, []), /broken/)
  isBroken = false
  assert.equal(await join(3, []), '3')
})
