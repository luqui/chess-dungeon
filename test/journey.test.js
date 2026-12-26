import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Atlas, boxIn } from '../atlas.js'
import { frame } from '../camera.js'
import { headFor, sights, stay } from '../journey.js'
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

test('all that a journey passes is in the picture of a sight, at about its size', () => {
  const atlas = new Atlas(book)
  const [panel, step] = [{ width: 390, height: 200 }, 4]
  const lines = [[], ['e2e4'], ['e2e4', 'e7e5'], ['e2e4', 'c7c5', 'g1f3', 'd7d6', 'd2d4'], ['d2d4', 'd7d5', 'c2c4', 'e7e6'], ['c2c4']]
  const viewOf = line => { const wing = atlas.find(line); return { wing, box: frame(wing.shape, focus, 0.95) } }
  for (const from of lines) for (const to of lines.filter(line => line !== from)) {
    const journey = headFor(stay(viewOf(from)), viewOf(to), 0, MS)
    const chosen = [viewOf(from), ...sights(journey, 0, panel, step)]
    assert.deepEqual(chosen.at(-1), journey.target)
    for (let t = 0; t <= MS; t += 50) {
      const view = journey.at(t)
      const places = chosen.map(({ wing, box }) => {
        const place = boxIn(view, wing)
        const zoom = place.width / box.width
        return { zoom, x: place.x - box.x * zoom, y: place.y - box.y * zoom, width: panel.width * zoom, height: panel.height * zoom }
      })
      const spare = 0.04 * panel.width
      assert.ok(places.some(({ x, y, width, height }) =>
        x < spare && y < spare && x + width > panel.width - spare && y + height > panel.height - spare),
      `${from} to ${to}: nothing is missing at ${t}`)
      assert.ok(places.some(({ zoom }) => Math.max(zoom, 1 / zoom) < step * 1.5), `${from} to ${to}: no picture is much too coarse at ${t}`)
    }
  }
})

test('a journey starts where the view was, or is over at once, however deep the places are', () => {
  const atlas = new Atlas(book)
  const shuffle = ['g1f3', 'g8f6', 'f3g1', 'f6g8']
  const viewOf = plies => {
    const wing = atlas.find(Array.from({ length: plies }, (_, i) => shuffle[i % 4]))
    return { wing, box: frame(wing.shape, focus, 0.95) }
  }
  for (const from of [0, 1, 2, 9, 20, 60, 500]) for (const to of [0, 1, 3, 10, 21, 58, 499]) {
    const [start, target] = [viewOf(from), viewOf(to)]
    const journey = headFor(stay(start), target, 0, MS)
    assert.ok(journey.until === MS || Math.abs(from - to) > 5, `a short way is travelled, from ${from} to ${to}`)
    const seen = boxIn(journey.at(0), (journey.until === MS ? start : target).wing)
    const { box } = journey.until === MS ? start : target
    for (const side of ['x', 'y', 'width', 'height']) {
      assert.ok(Math.abs(seen[side] - box[side]) < 0.01, `${side} from ${from} to ${to}: ${seen[side]} is not ${box[side]}`)
    }
  }
})
