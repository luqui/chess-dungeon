import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Atlas } from '../atlas.js'
import { between, frame, project, withinSides } from '../camera.js'
import { placeLabels } from '../labels.js'
import { Book, START, applyUci, boardAt } from '../book.js'
import { seeded } from './fixture.js'

const book = new Book(JSON.parse(readFileSync(new URL('../book.json', import.meta.url))))
const area = b => b.width * b.height
const overlap = (a, b) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
const near = (a, b, message, scale = 1) => assert.ok(Math.abs(a - b) < 1e-6 * scale, `${message}: ${a} is not ${b}`)

function randomLine(random, plies) {
  let key = START
  const line = []
  while (line.length < plies) {
    const theory = book.theory(key).map(m => m.uci)
    const moves = theory.length && random() < 0.8 ? theory : boardAt(key).moves({ verbose: true }).map(m => m.lan)
    if (!moves.length) break
    line.push(moves[Math.floor(random() * moves.length)])
    key = applyUci(key, line.at(-1)).key
  }
  return line
}

test('every line has a place inside its opening, which never moves', () => {
  const lines = Array.from({ length: 60 }, (_, i) => randomLine(seeded((i + 1) * 7919), 10))
  const [atlas, other] = [new Atlas(book), new Atlas(book)]
  const places = lines.map(line => atlas.find(line).box)
  for (const [i, line] of [...lines.entries()].reverse()) {
    assert.deepEqual(other.find(line).box, places[i], 'whatever is looked at first')
    let wing = atlas.root
    for (const [ply] of line.entries()) {
      const next = atlas.find(line.slice(0, ply + 1))
      assert.equal(next.key, applyUci(wing.key, line[ply]).key)
      assert.ok(area(next.box) > 0 && area(next.box) < area(wing.box))
      near(overlap(next.box, wing.box) / area(next.box), 1, line.join(' '))
      wing = next
    }
  }
})

test('neighbouring wings are apart, and the more popular one is larger', () => {
  const atlas = new Atlas(book)
  for (const line of [[], ['e2e4'], ['e2e4', 'c7c5'], ['d2d4', 'g8f6']]) {
    const { key } = atlas.find(line)
    const moves = book.theory(key).sort((a, b) => b.games - a.games)
    const boxes = moves.map(m => atlas.find([...line, m.uci]).box)
    boxes.forEach((box, i) => boxes.slice(0, i).forEach(b => {
      near(overlap(box, b), 0, 'apart')
      assert.ok(area(b) >= area(box) * 0.95, `${line} ${i}`)
    }))
  }
})

test('the camera frames a wing in the middle of the panel, with its surroundings', () => {
  const [panel, focus] = [{ width: 390, height: 200 }, { x: 10, y: 60, width: 370, height: 120 }]
  const random = seeded(7919)
  for (let i = 0; i < 100; i++) {
    const box = { x: random(), y: random(), width: random() ** 4 + 1e-5, height: random() ** 4 + 1e-5 }
    const camera = frame(box, panel, focus, 0.8)
    const shown = project(box, camera, panel)
    near(shown.x + shown.width / 2, 195, 'centred', 100)
    near(shown.y + shown.height / 2, 120, 'centred', 100)
    near(Math.max(shown.width / 370, shown.height / 120), 0.8, 'as large as asked')
    near(shown.width / shown.height, box.width / box.height, 'undistorted', shown.width / shown.height)
  }
})

test('the camera does not look past the sides of the world, unless it sees all of it', () => {
  const world = { x: 0, y: 0, width: 3, height: 1 }
  const camera = (x, width) => ({ x, y: -0.2, width, height: width / 2 })
  assert.deepEqual(withinSides(camera(-0.4, 1), world), camera(0, 1))
  assert.deepEqual(withinSides(camera(2.5, 1), world), camera(2, 1))
  assert.deepEqual(withinSides(camera(1.2, 1), world), camera(1.2, 1))
  assert.deepEqual(withinSides(camera(1, 4), world), camera(-0.5, 4))
})

test('the camera moves smoothly from one view to the next, without leaving their neighbourhood', () => {
  const [far, close] = [{ x: 0, y: 0, width: 3.4, height: 1 }, { x: 0.7, y: 0.2, width: 0.034, height: 0.01 }]
  assert.deepEqual([between(far, close, 0), between(far, close, 1)], [far, close])
  assert.deepEqual(between(far, far, 0.5), far)
  let last = far
  for (let t = 0.05; t < 1; t += 0.05) {
    const now = between(far, close, t)
    near(now.width / last.width, 0.01 ** 0.05, 'steady zoom')
    near(overlap(now, close) / area(close), 1, 'the goal stays in view')
    last = now
  }
})

test('labels fit their regions, keep apart, and do not repeat the region around them', () => {
  const atlas = new Atlas(book)
  const [panel, focus] = [{ width: 390, height: 200 }, { x: 0, y: 60, width: 390, height: 120 }]
  const measure = (text, size) => text.length * size * 0.55
  const named = []
  for (const line of [[], ['e2e4'], ['e2e4', 'c7c5'], ['e2e4', 'c7c5', 'g1f3'], ['d2d4', 'd7d5', 'c2c4']]) {
    const here = atlas.find(line)
    const camera = frame(here.box, panel, focus, 0.9)
    const labels = placeLabels({ atlas, book, camera, panel, focus, line, measure })
    assert.ok(labels.length >= 2, `${line}: ${labels.length} labels`)
    labels.forEach((label, i) => {
      const box = { x: label.x - label.width / 2, y: label.y - label.height / 2, width: label.width, height: label.height }
      near(overlap(box, project(label.wing.box, camera, panel)), area(box), `${label.rows} fits`, area(box))
      near(overlap(box, focus), area(box), `${label.rows} is all in view`, area(box))
      const anchor = project({ ...label.anchor, width: 0, height: 0 }, camera, panel)
      near(Math.hypot(anchor.x - label.x, anchor.y - label.y), 0, 'anchored to the map', 1000)
      labels.slice(0, i).forEach(other => near(overlap(project(other.wing.box, camera, panel), box), 0, 'apart'))
    })
    named.push(labels.map(l => l.rows.join(' ')))
  }
  assert.ok(named[1].some(name => name.startsWith('Sicilian')), named[1].join())
  assert.ok(named[2].concat(named[3]).every(name => !name.startsWith('Sicilian Defense')), named[3].join())
})
