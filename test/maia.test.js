import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { maia, seeded } from './fixture.js'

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

// The runtime mixes up runs that overlap, and shows it once they start at different times.
test('Maia gives the same answers to callers who ask while it is busy with others', async () => {
  const asked = reference.slice(0, 6)
  const alone = []
  for (const { rating, moves } of asked) alone.push(await maia(rating, moves))
  for (const seed of [1, 2, 3]) {
    const random = seeded(seed * 7919)
    await Promise.all(Array.from({ length: 8 }, async () => {
      for (let n = 0; n < 4; n++) {
        for (let ticks = Math.floor(random() * 12); ticks--;) await null
        const i = Math.floor(random() * asked.length)
        assert.deepEqual(await maia(asked[i].rating, asked[i].moves), alone[i], `seed ${seed}, ${asked[i].name}`)
      }
    }))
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

test('the network does not claim more memory than a phone gives', async () => {
  const claimed = []
  const { Memory } = WebAssembly
  WebAssembly.Memory = function (limits) {
    claimed.push(limits.maximum)
    return new Memory(limits)
  }
  await import('../maia.js?again')
  const memory = new WebAssembly.Memory({ initial: 1, maximum: 65536, shared: true })
  WebAssembly.Memory = Memory
  assert.ok(memory.buffer.byteLength > 0 && claimed.length === 1 && claimed[0] <= 4096)
})
