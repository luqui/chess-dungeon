import test from 'node:test'
import assert from 'node:assert/strict'
import { maySetOut } from '../offers.js'
import { readFileSync } from 'node:fs'
import { Cloud } from '../cloud.js'
import { FREE_POSITIONS, SERVER, shopFor } from '../shop.js'
import { memoryStorage } from './fixture.js'

test('the free game goes up to its limit, and the full one beyond', () => {
  const table = [0, FREE_POSITIONS - 1, FREE_POSITIONS, 10 * FREE_POSITIONS].map(positions => [false, true].map(hasFullGame => maySetOut({ positions, hasFullGame })))
  assert.deepEqual(table, [[true, true], [true, true], [false, true], [false, true]])
})

test('the official game has the shop that its server serves, and any other copy is full without one', () => {
  const [, official] = readFileSync(new URL('../server/wrangler.toml', import.meta.url), 'utf8').match(/^GAME_URL = "(.+)"$/m)
  const isFull = origin => new Cloud({ storage: memoryStorage(), ...shopFor(origin) }).hasFullGame
  assert.deepEqual(shopFor(new URL(official).origin), { server: SERVER, seller: 'stripe' })
  assert.deepEqual([new URL(official).origin, 'http://localhost:8080', 'https://localhost', 'capacitor://localhost'].map(isFull), [false, true, true, true])
})
