import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Atlas } from '../atlas.js'
import { Book, START, applyUci } from '../book.js'
import { Dungeon } from '../dungeon.js'
import { MapView } from '../mapview.js'
import { memoryStorage } from './fixture.js'
import { fakeScreen } from './screen.js'

const book = new Book(JSON.parse(readFileSync(new URL('../book.json', import.meta.url))))
const panel = { width: 390, height: 200 }
const focus = { getBoundingClientRect: () => ({ x: 10, y: 60, width: 370, height: 120 }) }
const line = ['e2e4', 'e7e5', 'g1f3', 'b8c6']

const popular = async (rating, moves) => {
  const theory = book.theory(moves.reduce((key, uci) => applyUci(key, uci).key, START))
  const games = theory.reduce((sum, m) => sum + m.games, 0)
  return Object.fromEntries(theory.map(m => [m.uci, m.games / games]))
}

async function openMap() {
  const dungeon = new Dungeon(memoryStorage(), 'w', popular)
  dungeon.clear(line.map((uci, i) => ({ uci, key: line.slice(0, i + 1).reduce((key, u) => applyUci(key, u).key, START) })))
  const plan = await dungeon.plan()
  const { element, ...screen } = fakeScreen(panel)
  const view = new MapView(element, new Atlas(book), book)
  const explored = new Set(line.map((_, i) => line.slice(0, i + 1).join()))
  const lineOf = wing => (wing?.parent ? [...lineOf(wing.parent), ...(wing.uci ? [wing.uci] : [])] : [])
  const known = wing => explored.has(lineOf(wing).join())
  const show = plies => view.show(plan, line.slice(0, plies), { levelOf: () => 1, isExplored: known, isCleared: known, focus })
  return { show, ...screen }
}

test('nothing jumps on the map, whenever the next move comes', async () => {
  const { show, run } = await openMap()
  show(0)
  let last
  for (let i = 0; i < 2000; i++) last = run(1) ?? last
  const jumps = []
  // The steps are so short that only a jump makes a difference between two pictures.
  for (const [plies, ms] of [[1, 250], [2, 2000], [3, 600], [4, 2000], [2, 700], [0, 2000]]) {
    show(plies)
    for (let i = 0; i < ms; i++) {
      const picture = run(1)
      if (!picture) break
      const change = picture.reduce((most, x, k) => Math.max(most, Math.abs(x - last[k])), 0)
      if (change > 0.08) jumps.push(`${change.toFixed(2)} at ${i} ms towards ${plies} plies`)
      last = picture
    }
  }
  assert.deepEqual(jumps, [])
})

test('the map moves without drawing what is on it again and again', async () => {
  const { show, run, drawn } = await openMap()
  show(0)
  while (run(16));
  const whole = drawn()
  for (const plies of [1, 2, 4, 0]) {
    show(plies)
    const frames = []
    while (run(16)) frames.push(drawn())
    assert.ok(frames.length > 60, 'it moves')
    assert.ok(Math.max(...frames) <= 350, `${Math.max(...frames)} shapes in a frame towards ${plies} plies`)
    const average = frames.reduce((sum, n) => sum + n) / frames.length
    assert.ok(average < 60, `${average.toFixed()} shapes a frame towards ${plies} plies, of ${whole}`)
  }
})

test('the map fits its place on the page, even when that changes later', async () => {
  const { show, run, resize, canvases } = await openMap()
  show(0)
  run(16)
  resize({ height: 120 })
  assert.ok(run(16).some(x => x > 0), 'it is drawn again')
  for (const canvas of canvases) assert.deepEqual([canvas.width, canvas.height], [panel.width, 120])
  while (run(16));
  resize({ width: 0, height: 0 })
  assert.equal(run(16), null, 'a hidden map does nothing')
})
