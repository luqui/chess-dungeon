import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Atlas, around, boxIn, lineTo, widen } from '../atlas.js'
import { between, frame, inside, sideways } from '../camera.js'
import { placeLabels, placeMoves } from '../labels.js'
import { stepTowards } from '../step.js'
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
const UNIT = { x: 0, y: 0, width: 1, height: 1 }

test('every line has a place inside its opening, which never moves', () => {
  const lines = Array.from({ length: 40 }, (_, i) => randomLine(seeded((i + 1) * 7919), 12))
  const [atlas, other] = [new Atlas(book), new Atlas(book)]
  const places = lines.map(line => around(atlas.find(line)).map(w => w.place))
  for (const [i, line] of [...lines.entries()].reverse()) {
    const wing = other.find(line)
    assert.deepEqual(around(wing).map(w => w.place), places[i], 'whatever is looked at first')
    assert.deepEqual(lineTo(wing), line)
    assert.equal(wing.key, line.reduce((key, uci) => applyUci(key, uci).key, START))
    for (const { place, shape, parent } of around(wing).slice(0, -1)) {
      assert.ok(area(place) > 0 && area(place) < 1)
      near(overlap(place, UNIT) / area(place), 1, line.join(' '))
      near(shape, parent.shape * place.width / place.height, 'undistorted', shape)
    }
  }
})

test('outside the book, likelier moves have more room, and none is too small to see', async () => {
  const guess = async line => {
    const random = seeded(line.length + 1)
    const moves = boardAt(line.reduce((key, uci) => applyUci(key, uci).key, START)).moves({ verbose: true })
    const weights = moves.map(() => random() ** 8)
    const total = weights.reduce((a, b) => a + b)
    return Object.fromEntries(moves.map((m, i) => [m.lan, weights[i] / total]))
  }
  const atlas = new Atlas(book, guess)
  const line = ['h2h4', 'e7e5', 'e2e4', 'g8f6']
  assert.equal(atlas.find(line), null, 'the guesses are not there yet')
  await atlas.chart(line)
  for (const wing of around(atlas.find(line)).filter(w => w.uncharted)) {
    const likely = await guess(lineTo(wing))
    const sizes = atlas.open(wing).toSorted((a, b) => likely[b.uci] - likely[a.uci]).map(w => area(w.place))
    sizes.slice(1).forEach((size, i) => assert.ok(size <= sizes[i] * 1.2, 'the likelier one is larger, but for its walls'))
    assert.ok(sizes[0] > 5 * sizes.at(-1), 'they differ')
    assert.ok(sizes.at(-1) > 0.003, 'the smallest can be seen')
  }
  const lost = new Atlas(book, async () => { throw new Error('no guesses today') })
  await lost.chart(line)
  assert.deepEqual(lineTo(lost.find(line)), line, 'without guesses there is still a map')
})

test('the atlas is the same wherever the guesses are made, up to their last digits', async () => {
  const line = ['h2h4', 'e7e5', 'e2e4', 'g8f6']
  const placesWith = async error => {
    const atlas = new Atlas(book, async moves => {
      const legal = boardAt(moves.reduce((key, uci) => applyUci(key, uci).key, START)).moves({ verbose: true })
      return Object.fromEntries(legal.map((m, i) => [m.lan, (1 + i % 7) / 100 + error * (-1) ** i]))
    })
    await atlas.chart(line)
    return around(atlas.find(line)).map(wing => atlas.open(wing)?.map(({ uci, place }) => ({ uci, place })) ?? null)
  }
  assert.deepEqual(await placesWith(1e-7), await placesWith(-1e-7))
})

test('neighbouring wings are apart, and the more popular one is larger', () => {
  const atlas = new Atlas(book)
  for (const line of [[], ['e2e4'], ['e2e4', 'c7c5'], ['d2d4', 'g8f6']]) {
    const wing = atlas.find(line)
    const moves = book.theory(wing.key).sort((a, b) => b.games - a.games)
    const boxes = moves.map(m => atlas.enter(wing, m.uci).place)
    boxes.forEach((box, i) => boxes.slice(0, i).forEach(b => {
      near(overlap(box, b), 0, 'apart')
      assert.ok(area(b) >= area(box) * 0.9, `${line} ${i}`)
    }))
  }
})

const panel = { width: 390, height: 200 }
const focus = { x: 10, y: 60, width: 370, height: 120 }

test('a view shows the same wings in the same places, however deep it is', () => {
  const atlas = new Atlas(book)
  for (let i = 1; i <= 20; i++) {
    const wing = atlas.find(randomLine(seeded(i * 7919), 60))
    const view = { wing, box: frame(wing.shape, focus, 0.95) }
    near(view.box.x + view.box.width / 2, 195, 'centred', 100)
    near(view.box.y + view.box.height / 2, 120, 'centred', 100)
    near(Math.max(view.box.width / 370, view.box.height / 120), 0.95, 'as large as asked')
    const wide = widen(view, panel)
    const again = boxIn(wide, wing)
    for (const side of ['x', 'y', 'width', 'height']) near(again[side], view.box[side], side, 1000)
    const [from, to] = [wide.box, { ...UNIT, width: wide.box.width * 7, height: wide.box.height * 7 }]
    assert.deepEqual([between(from, to, 0), between(from, to, 1)], [from, to])
  }
})

test('the view moves smoothly from one place to the next, without leaving their neighbourhood', () => {
  const box = { x: 0.7, y: 0.2, width: 0.01, height: 0.01 }
  const far = { x: 0, y: 0, width: 390, height: 200 }
  const close = { x: -0.7 * 39000, y: -0.2 * 20000, width: 39000, height: 20000 }
  let last = far
  for (let t = 0.05; t < 1; t += 0.05) {
    const now = between(far, close, t)
    near(now.width / last.width, 100 ** 0.05, 'steady zoom')
    const goal = inside(now, box)
    near(overlap(goal, far) / area(goal), 1, 'the goal stays in view')
    last = now
  }
  assert.deepEqual(between(far, far, 0.5), far)
})

test('the view does not look past the sides of the world, unless it sees all of it', () => {
  const shifted = world => world.x + sideways(world, panel)
  assert.equal(shifted({ x: 50, width: 1000 }), 0)
  assert.equal(shifted({ x: -900, width: 1000 }), -610)
  assert.equal(shifted({ x: -300, width: 1000 }), -300)
  assert.equal(shifted({ x: 0, width: 300 }), 45)
})

test('pointing at the map means one step towards that place', () => {
  const atlas = new Atlas(book)
  const line = ['e2e4', 'e7e5']
  const here = { wing: atlas.find(line), box: { x: 0, y: 0, width: 400, height: 400 / atlas.find(line).shape } }
  const middle = wing => { const b = boxIn(here, wing); return { x: b.x + b.width / 2, y: b.y + b.height / 2 } }
  const step = (wing, known = () => false) => stepTowards(atlas, here, middle(wing), known)
  for (const beyond of [['g1f3'], ['g1f3', 'b8c6'], ['g1f3', 'b8c6', 'f1b5']]) {
    assert.equal(step(atlas.find([...line, ...beyond])).uci, 'g1f3', 'however deep the place')
  }
  for (const elsewhere of [['e2e4', 'c7c5'], ['d2d4']]) assert.deepEqual(step(atlas.find(elsewhere)), { back: true })
  const odd = atlas.find([...line, 'a2a4'])
  assert.deepEqual(step(odd), { fog: true })
  assert.equal(step(odd, wing => wing.uci === 'a2a4').uci, 'a2a4', 'until the trainee has been there')
  const town = { wing: atlas.root, box: here.box }
  assert.equal(stepTowards(atlas, town, { x: -50, y: -50 }, () => false), null, 'nothing is outside')
})

test('labels fit their regions, keep apart, and do not repeat the region around them', () => {
  const atlas = new Atlas(book)
  const focus = { x: 0, y: 60, width: 390, height: 120 }
  const measure = (text, size) => text.length * size * 0.55
  const named = []
  for (const line of [[], ['e2e4'], ['e2e4', 'c7c5'], ['e2e4', 'c7c5', 'g1f3'], ['d2d4', 'd7d5', 'c2c4']]) {
    const here = atlas.find(line)
    const view = { wing: here, box: frame(here.shape, focus, 0.9) }
    const labels = placeLabels({ atlas, book, view, panel, focus, measure })
    assert.ok(labels.length >= 2, `${line}: ${labels.length} labels`)
    labels.forEach((label, i) => {
      const box = { x: label.x - label.width / 2, y: label.y - label.height / 2, width: label.width, height: label.height }
      near(overlap(box, boxIn(view, label.wing)), area(box), `${label.rows} fits`, area(box))
      near(overlap(box, focus), area(box), `${label.rows} is all in view`, area(box))
      const anchor = inside(boxIn(view, label.wing), label.anchor)
      near(Math.hypot(anchor.x - label.x, anchor.y - label.y), 0, 'anchored to the map', 1000)
      labels.slice(0, i).forEach(other => near(overlap(boxIn(view, other.wing), box), 0, 'apart'))
    })
    named.push(labels.map(l => l.rows.join(' ')))
  }
  assert.ok(named[1].some(name => name.startsWith('Sicilian')), named[1].join())
  assert.ok(named[2].concat(named[3]).every(name => !name.startsWith('Sicilian Defense')), named[3].join())
})

test('the moves that the trainee has played are named, apart from each other and from openings', () => {
  const panel = { x: 0, y: 0, width: 900, height: 700 }
  const measure = (text, size) => 0.5 * size * text.length
  const atlas = new Atlas(book)
  const [seen, all] = [new Set(), []]
  for (const isFirst of [true, false]) {
    for (let i = 1; i <= 12; i++) {
      const line = randomLine(seeded(i * 7919), 2 + (i % 4))
      const known = new Set(Array.from({ length: 30 }, (_, k) => randomLine(seeded(i * 7919 + k), 8)).flatMap(way => way.map((_, n) => way.slice(0, n + 1).join())))
      line.forEach((_, n) => known.add(line.slice(0, n + 1).join()))
      const wing = atlas.find(line.slice(0, i % 3))
      const view = { wing, box: frame(wing.shape, panel, 0.95) }
      const names = placeLabels({ atlas, book, view, panel, focus: panel, measure })
      const moves = placeMoves({ view, panel, focus: panel, isFirst, isExplored: wing => known.has(lineTo(wing).join()), names, measure })
      all.push(...moves)
      const boxes = [...moves, ...names].map(({ x, y, width, height }) => ({ x: x - width / 2, y: y - height / 2, width, height }))
      moves.forEach(({ wing, rows, x, y }, n) => {
        const way = lineTo(wing)
        assert.deepEqual(rows, [applyUci(wing.parent.key, wing.uci).san])
        assert.ok(known.has(way.join()) && way.length % 2 === (isFirst ? 1 : 0), `${way}: a move of the trainee`)
        assert.ok(!around(view.wing).includes(wing) && !names.some(name => name.wing === wing))
        const box = boxIn(view, wing)
        assert.ok(x > box.x && x < box.x + box.width && y > box.y && y < box.y + box.height, `${way}: in its wing`)
        boxes.forEach((other, k) => k !== n && near(overlap(boxes[n], other), 0, `${way}: apart`))
        seen.add(isFirst)
      })
    }
  }
  assert.ok(all.length > 40 && seen.size === 2, `${all.length} moves were named`)
})
