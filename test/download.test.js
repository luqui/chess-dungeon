import test from 'node:test'
import assert from 'node:assert/strict'
import { statSync } from 'node:fs'
import { download, PARTS } from '../download.js'
import { seeded } from './fixture.js'

const body = (bytes, random) => new ReadableStream({
  async start(controller) {
    for (let at = 0; at < bytes.length;) {
      const next = at + 1 + Math.floor(random() * 40)
      controller.enqueue(bytes.slice(at, next))
      at = next
      for (let ticks = Math.floor(random() * 5); ticks--;) await null
    }
    controller.close()
  },
})

test('files arrive whole, while the share that is there grows from nothing to all, however they come', async () => {
  for (let seed = 1; seed <= 20; seed++) {
    const random = seeded(seed)
    const files = Object.fromEntries(['a', 'b.wasm', 'c'].map(name => [name, Uint8Array.from({ length: 1 + random() * 300 }, () => random() * 256)]))
    // What is known of the sizes may be wrong.
    const sizes = Object.fromEntries(Object.entries(files).map(([name, { length }]) => [name, Math.ceil(length * (seed % 3 ? 1 : 0.5 + random()))]))
    const shares = [0]
    const got = await download(sizes, share => shares.push(share), async name => new Response(body(files[name], random)))
    for (const name in files) assert.deepEqual(new Uint8Array(await got[name].arrayBuffer()), files[name], `seed ${seed}`)
    assert.equal(got['b.wasm'].type, 'application/wasm')
    assert.ok(shares.every((share, i) => share <= 1 && (!i || share >= shares[i - 1])), `seed ${seed}: ${shares}`)
    assert.equal(shares.at(-1), 1, `seed ${seed}`)
  }
})

test('a file that is not there is a failure', async () => {
  await assert.rejects(download({ a: 1, b: 1 }, () => {}, async name => new Response('x', { status: name === 'b' ? 404 : 200 })), /b could not load/)
})

test('the sizes of the parts of the game are right', () => {
  assert.deepEqual(PARTS, Object.fromEntries(Object.keys(PARTS).map(file => [file, statSync(new URL(`../${file}`, import.meta.url)).size])))
})
