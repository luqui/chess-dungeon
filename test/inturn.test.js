import test from 'node:test'
import assert from 'node:assert/strict'
import { inTurn } from '../inturn.js'
import { seeded } from './fixture.js'

const pause = async ticks => { while (ticks--) await null }

test('calls never overlap, start in the order they were made, and each gets its own answer or failure', async () => {
  for (let seed = 1; seed <= 50; seed++) {
    const random = seeded(seed * 7919)
    const ticks = () => Math.floor(random() * 6)
    const [asked, started] = [[], []]
    let busy = 0
    const call = inTurn(async n => {
      assert.equal(++busy, 1, `seed ${seed}`)
      started.push(n)
      await pause(ticks())
      busy--
      if (n % 3 === 0) throw new Error(`failed ${n}`)
      return n * 2
    })
    await Promise.all(Array.from({ length: 20 }, async (_, n) => {
      await pause(ticks())
      asked.push(n)
      if (n % 3 === 0) await assert.rejects(call(n), { message: `failed ${n}` })
      else assert.equal(await call(n), n * 2, `seed ${seed}`)
    }))
    assert.deepEqual(started, asked, `seed ${seed}`)
  }
})
