import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Atlas, boxIn } from '../atlas.js'
import { frame } from '../camera.js'
import { headFor, stay } from '../journey.js'
import { Book } from '../book.js'
import { seeded } from './fixture.js'

const book = new Book(JSON.parse(readFileSync(new URL('../book.json', import.meta.url))))
const focus = { x: 10, y: 60, width: 370, height: 120 }
const MS = 1000

test('a journey that changes its mind never stops or jumps, and ends where it was last headed', () => {
  const atlas = new Atlas(book)
  const lines = [[], ['e2e4'], ['e2e4', 'e7e5'], ['e2e4', 'c7c5', 'g1f3'], ['d2d4'], ['d2d4', 'd7d5', 'c2c4', 'e7e6']]
  const viewOf = line => { const wing = atlas.find(line); return { wing, box: frame(wing.shape, focus, 0.95) } }
  for (let seed = 1; seed <= 60; seed++) {
    const random = seeded(seed * 7919)
    const pick = () => viewOf(lines[Math.floor(random() * lines.length)])
    let [journey, now] = [stay(pick()), 0]
    for (let turn = 0; turn < 6; turn++) {
      const next = headFor(journey, pick(), now, MS)
      const look = (j, t) => { const { x, y, width } = boxIn(j.at(t), atlas.root); return [x / width, y / width, Math.log(width)] }
      const speed = (j, t) => look(j, t + 1e-3).map((v, i) => (v - look(j, t)[i]) / 1e-3)
      look(next, now).forEach((v, i) => assert.ok(Math.abs(v - look(journey, now)[i]) < 1e-9, 'it starts from where it is'))
      speed(next, now).forEach((v, i) => assert.ok(Math.abs(v - speed(journey, now)[i]) < 1e-6, 'as fast as it was going'))
      const end = next.at(next.until)
      assert.deepEqual(end, next.target)
      journey = next
      now += random() * 1.3 * MS
    }
  }
})
