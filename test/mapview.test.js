import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Atlas, boxIn } from '../atlas.js'
import { Book, START, applyUci } from '../book.js'
import { frame } from '../camera.js'
import { Dungeon } from '../dungeon.js'
import { Quest } from '../quest.js'
import { MapView } from '../mapview.js'
import { at, memoryStorage } from './fixture.js'
import { loadArt } from '../loot.js'
import { fakeScreen, makeCanvas } from './screen.js'

const book = new Book(JSON.parse(readFileSync(new URL('../book.json', import.meta.url))))
const panel = { width: 390, height: 200 }
const focus = { getBoundingClientRect: () => ({ x: 10, y: 60, width: 370, height: 120 }) }
const line = ['e2e4', 'e7e5', 'g1f3', 'b8c6']

const popular = async (rating, moves) => {
  const theory = book.theory(moves.reduce((key, uci) => applyUci(key, uci).key, START))
  const games = theory.reduce((sum, m) => sum + m.games, 0)
  return Object.fromEntries(theory.map(m => [m.uci, m.games / games]))
}

// `explored` are the lines that the trainee has played, and `cleared` the rooms of the level.
async function openMap({ cleared = line, explored = [line], guess } = {}) {
  const dungeon = new Dungeon(new Quest(memoryStorage()), 'w', popular)
  dungeon.clear(cleared.map((uci, i) => ({ uci, key: at(...cleared.slice(0, i + 1)) })))
  const plan = await dungeon.plan()
  const { element, ...screen } = fakeScreen(panel)
  const view = new MapView(element, new Atlas(book, guess), book)
  const trodden = new Set(explored.flatMap(moves => moves.map((_, i) => moves.slice(0, i + 1).join())))
  const lineOf = wing => (wing?.parent ? [...lineOf(wing.parent), ...(wing.uci ? [wing.uci] : [])] : [])
  const known = wing => trodden.has(lineOf(wing).join())
  const show = (plies, moves = line, more = {}) =>
    view.show(plan, moves.slice(0, plies), { levelOf: () => 1, isExplored: known, isCleared: known, focus, ...more })
  return { show, view, ...screen }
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

test('every place that the trainee has been shows on the map, in and out of the book', async () => {
  const way = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'g8f6', 'e1g1', 'f6e4', 'f1e1', 'd7d5', 'b1c3', 'e4c3', 'd2c3', 'f8e7']
  const ambush = [...way.slice(0, 11), 'c8g4', 'c3e4']
  const points = []
  for (let x = 15; x < 375; x += 10) for (let y = 65; y < 175; y += 10) points.push([x, y])
  const stops = [way, ambush].flatMap(moves => moves.map((_, i) => [i + 1, moves]).slice(2))
  // What each point leads to at every stop, and how light it is.
  const look = async explored => {
    const { show, view, run, canvases: [, { picture }] } = await openMap({ cleared: way.slice(0, 2), explored })
    return stops.map(([plies, moves]) => {
      show(plies, moves)
      while (run(16));
      return points.map(([x, y]) => ({
        uci: view.stepAt(x, y)?.uci, light: picture.cells[2 * (Math.floor(y / 10) * picture.columns + Math.floor(x / 10))],
      }))
    })
  }
  const atlas = new Atlas(book)
  const canBeSeen = (moves, next) => {
    const wing = atlas.find(moves)
    const { width, height } = boxIn({ wing, box: frame(wing.shape, focus.getBoundingClientRect(), 0.95) }, atlas.enter(wing, next))
    return Math.min(width, height) > 10
  }
  let ways = 0
  const [unknown, known] = [await look([]), await look([way, ambush])]
  stops.forEach(([plies, moves], stop) => {
    const so = moves.slice(0, plies).join()
    const isLit = test => {
      const gains = known[stop].flatMap((point, i) => (test(point) ? [point.light - unknown[stop][i].light] : []))
      return gains.reduce((sum, gain) => sum + gain, 0) > 0.02 * gains.length
    }
    assert.ok(isLit(() => true), `the trainee's place after ${so}`)
    for (const next of [way, ambush].filter(m => m.length > plies && m.slice(0, plies).join() === so).map(m => m[plies])) {
      if (!canBeSeen(moves.slice(0, plies), next)) continue
      ways++
      assert.ok(isLit(({ uci }) => uci === next), `the way to ${next} after ${so}`)
    }
  })
  assert.ok(ways > 15, `${ways} ways were looked at`)
})

test('the map waits for the guesses that it needs, and goes to the last place it was told', async () => {
  const way = ['h2h4', 'e7e5', 'e2e4']
  const answers = []
  const { show, view, run } = await openMap({ explored: [way], guess: () => new Promise(resolve => answers.push(resolve)) })
  const answer = async () => {
    answers.splice(0).forEach(resolve => resolve({}))
    await new Promise(setImmediate)
  }
  show(0)
  while (run(16));
  show(1, way)
  show(3, way)
  while (run(16));
  assert.equal(view.here.parent, null, 'it stays while it does not know the place')
  while (answers.length) await answer()
  assert.ok(run(16), 'it moves on')
  while (run(16)) await answer()
  assert.equal(view.here.uci, 'e2e4')
  assert.deepEqual(answers, [], 'it knows all that it shows')
})

test('the map shows places however deep they are', async () => {
  const deep = Array.from({ length: 500 }, (_, i) => ['g1f3', 'g8f6', 'f3g1', 'f6g8'][i % 4])
  const { show, view, run, canvases } = await openMap({ explored: [deep] })
  for (const plies of [500, 0, 499]) {
    show(plies, deep)
    while (run(16));
    const light = canvases[1].picture.cells.reduce((sum, x) => sum + x, 0)
    assert.ok(light > 1, `there is something to see at ${plies} plies: ${light}`)
    assert.ok(view.stepAt(195, 120), 'which can be pointed at')
  }
})

test('loot lies in rooms that are not cleared, and flies to and from the purse', async () => {
  await loadArt(async () => {
    const canvas = makeCanvas({ width: 20, height: 40 })
    canvas.getContext()
    return Object.assign(canvas, { isLoot: true })
  })
  const { show, run, loot } = await openMap({ cleared: ['e2e4', 'e7e5'] })
  const purse = { getBoundingClientRect: () => ({ x: 330, y: 180, width: 40, height: 16 }) }
  const finish = () => {
    const places = []
    while (run(16)) places.push(...loot())
    return places
  }
  const nearPurse = ([x, y]) => Math.hypot(x - 350, y - 188) < 30
  const isCleared = () => false
  show(0, line, { purse, isCleared })
  assert.ok(finish().length > 0, 'the other rooms of the level have some')
  const asked = []
  show(0, line, { purse, isCleared, hasLoot: room => { asked.push(room.key); return false } })
  assert.deepEqual([finish(), asked.length > 0, asked.every(Boolean)], [[], true, true], 'unless there is none')
  show(2, line, { purse })
  finish()
  const carried = [at('e2e4', 'e7e5'), at('e2e4', 'e7e5', 'g1f3', 'b8c6')]
  show(2, line, { purse, carried })
  const found = finish()
  assert.ok(!nearPurse(found[0]) && nearPurse(found.at(-1)), 'what is found flies to the purse')
  show(2, line, { purse, carried })
  assert.ok(!finish().some(nearPurse), 'only once')
  show(2, line, { purse, graves: [{ line: line.slice(0, 2), loot: carried }] })
  const dropped = finish().filter(([x, y]) => x > 0)
  assert.ok(dropped.some(nearPurse) && !nearPurse(dropped.at(-1)), 'what is dropped flies from it')
  const passed = [at('e2e4', 'e7e5')]
  show(4, line, { purse, isCleared, hasLoot: () => false, graves: [{ line: line.slice(0, 4), loot: passed }] })
  const pile = finish().at(-1)
  show(4, line, { purse, isCleared, hasLoot: () => false, carried: passed })
  const [start] = finish()
  assert.ok(Math.hypot(start[0] - pile[0], start[1] - pile[1]) < 15, `what is picked up flies from where it lay: ${start}, not ${pile}`)
  const places = graves => {
    show(0, line, { isCleared, hasLoot: () => false, graves })
    finish()
    show(0, line, { isCleared, hasLoot: () => false, graves })
    run(16)
    return new Set(loot().map(String)).size
  }
  const piles = [['e2e4', 'e7e5'], ['d2d4', 'd7d5']].map(way => ({ line: way, loot: [at(...way)] }))
  assert.deepEqual([places([]), places(piles.slice(0, 1)), places(piles)], [0, 1, 2], 'every pile shows')
  await loadArt(async () => null)
})
