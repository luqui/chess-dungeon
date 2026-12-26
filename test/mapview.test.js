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
const focus = { getBoundingClientRect: () => ({ left: 10, top: 60, width: 370, height: 120 }) }
const line = ['e2e4', 'e7e5', 'g1f3', 'b8c6']

const popular = async (rating, moves) => {
  const theory = book.theory(moves.reduce((key, uci) => applyUci(key, uci).key, START))
  const games = theory.reduce((sum, m) => sum + m.games, 0)
  return Object.fromEntries(theory.map(m => [m.uci, m.games / games]))
}

test('nothing jumps on the map, whenever the next move comes', async () => {
  const dungeon = new Dungeon(memoryStorage(), 'w', popular)
  dungeon.clear(line.map((uci, i) => ({ uci, key: line.slice(0, i + 1).reduce((key, u) => applyUci(key, u).key, START) })))
  const plan = await dungeon.plan()
  const { element, run } = fakeScreen(panel)
  const view = new MapView(element, new Atlas(book), book)
  const explored = new Set(line.map((_, i) => line.slice(0, i + 1).join()))
  const lineOf = wing => (wing?.parent ? [...lineOf(wing.parent), ...(wing.uci ? [wing.uci] : [])] : [])
  const known = wing => explored.has(lineOf(wing).join())
  const show = plies => view.show(plan, line.slice(0, plies), { levelOf: () => 1, isExplored: known, isCleared: known, focus })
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
