import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Book, START, applyUci } from '../book.js'
import { goodOptions } from '../judgement.js'
import { Morph } from '../morph.js'
import { Ways, alongRoot, layoutRoots, stepAt } from '../roots.js'
import { seeded } from './fixture.js'

const book = new Book(JSON.parse(readFileSync(new URL('../book.json', import.meta.url))))
const ways = new Ways(book)
const areas = [{ x: 16, y: 110, width: 430, height: 520 }, { x: 10, y: 60, width: 350, height: 110 }]

// Someone who has walked the book at random, and where they stopped on their last walk.
function walker(seed, walks) {
  const random = seeded(seed)
  const edges = new Map()
  let line
  for (let i = 0; i < walks; i++) {
    line = []
    let key = START
    for (let ply = 0; ply < 3 + 9 * random() && book.theory(key).length; ply++) {
      const moves = book.theory(key).slice(0, 5)
      const { uci } = moves[Math.floor(random() * moves.length)]
      edges.set(key, new Set([...edges.get(key) ?? [], uci]))
      line.push(uci)
      key = applyUci(key, uci).key
    }
  }
  return { line, movesFrom: key => [...edges.get(key) ?? []], isCleared: key => edges.has(key) }
}
const keyAfter = line => line.reduce((key, uci) => ways.after(key, uci).key, START)
const isIn = (area, { x, y }) => x >= area.x - 1 && x <= area.x + area.width + 1 && y >= area.y - 1 && y <= area.y + area.height + 1

// Pointing anywhere along a root means its door, unless a root of another door is about as near.
function checkPointing(nodes, way, known, told) {
  const parts = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]
  const places = [...nodes.values()].filter(({ part }) => part === 'fan')
    .flatMap(node => parts.map(t => ({ ...alongRoot(nodes, node, t), door: node.door, level: node.level })))
  let count = 0
  for (const place of places.filter(({ level }) => level <= 3)) {
    if (places.some(other => other.door !== place.door && Math.hypot(other.x - place.x, other.y - place.y) < 12)) continue
    if (Math.hypot(place.x - nodes.get(way.join(' ')).x, place.y - nodes.get(way.join(' ')).y) < 20) continue
    count++
    assert.deepEqual(stepAt(nodes, way, place, 30), known.includes(place.door) ? { uci: place.door } : { fog: true }, told)
  }
  assert.ok(count || !places.length, `some places are clear: ${told}`)
}

test('the roots show the way from town, and lead to each way on that is known or good', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const { line, ...knowledge } = walker(seed, 15)
    for (const area of areas) {
      for (let ply = 0; ply <= line.length; ply++) {
        const way = line.slice(0, ply)
        const key = keyAfter(way)
        const good = book.has(key) ? goodOptions(book, key, 150).map(m => m.uci) : []
        const nodes = layoutRoots(ways, { line: way, area, ...knowledge, doors: good })
        const told = `seed ${seed}, after ${way.join(' ')}`
        const heights = way.map((_, i) => nodes.get(way.slice(0, i + 1).join(' ')).y)
        assert.ok([area.y, ...heights].every((y, i, all) => !i || y > all[i - 1]), `it only goes down: ${told}`)
        for (const [id, node] of nodes) {
          assert.ok(isIn(area, node), `${id} is in view: ${told}`)
          assert.equal(node.key, keyAfter(id ? id.split(' ') : []), `${id} is a line of play`)
        }
        const known = knowledge.movesFrom(key)
        const doors = [...nodes.values()].filter(({ part, level }) => part === 'fan' && level === 1)
        assert.deepEqual(doors.map(({ uci }) => uci).sort(), [...new Set([...known, ...good])].sort(), told)
        if (seed === 1) checkPointing(nodes, way, known, told)
        if (ply) assert.deepEqual(stepAt(nodes, way, nodes.get(way.slice(0, -1).join(' ')), 30), { back: true }, `up leads back: ${told}`)
      }
    }
  }
})

// Which way each root turns off the one before it, and which way each pair of siblings lies around
// their parent, as { name: -1 or 1 }.
function turnsOf(nodes) {
  const turns = new Map()
  const siblings = new Map()
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
  for (const [id, node] of nodes) {
    if (node.from === null) continue
    const parent = nodes.get(node.from)
    // Where the way on is straight down, a turn is a side of the parent.
    if (node.part === 'trail' || (node.part === 'fan' && node.level === 1)) turns.set(id, Math.sign(node.x - parent.x))
    for (const [other, place] of siblings.get(node.from) ?? []) {
      const [a, b] = id < other ? [node, place] : [place, node]
      turns.set([id, other].sort().join(' | '), Math.sign(cross(parent, a, b)))
    }
    siblings.set(node.from, [...siblings.get(node.from) ?? [], [id, node]])
  }
  return turns
}

test('a root keeps its side of its parent and its siblings, wherever the trainee goes and whatever they learn', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const { line } = walker(seed, 15)
    for (const area of areas) {
      const known = new Map()
      const compare = (nodes, told) => {
        for (const [name, turn] of turnsOf(nodes)) {
          assert.equal(turn, known.get(name) ?? turn, `${name} changes sides: seed ${seed}, ${told}`)
          known.set(name, turn)
        }
      }
      for (const walks of [1, 5, 15]) {
        const { line: _, ...knowledge } = walker(seed, walks)
        for (let ply = 0; ply <= line.length; ply++) {
          const way = line.slice(0, ply)
          const key = keyAfter(way)
          const good = book.has(key) ? goodOptions(book, key, 150).map(m => m.uci) : []
          for (const doors of [good, null]) compare(layoutRoots(ways, { line: way, area, ...knowledge, doors }), `after ${way.join(' ')}`)
        }
      }
    }
  }
})

test('the way from town shows however deep it is', () => {
  const line = Array.from({ length: 300 }, (_, i) => ['g1f3', 'g8f6', 'f3g1', 'f6g8'][i % 4])
  const nodes = layoutRoots(ways, { line, area: areas[0], movesFrom: () => [], isCleared: () => true })
  for (const node of nodes.values()) assert.ok(isIn(areas[0], node) && [node.x, node.y].every(Number.isFinite))
  assert.ok(nodes.get(line.join(' ')).y - nodes.get(line.slice(0, 298).join(' ')).y > 40, 'the last room stands apart')
})

test('a picture that is shown again does not move', () => {
  const picture = () => new Map([['', { from: null, numbers: [1, 2] }]])
  const morph = new Morph(900, (_, target) => target)
  morph.to(picture(), 0)
  morph.to(new Map([['', { from: null, numbers: [5, 6] }]]), 0)
  morph.to(new Map([['', { from: null, numbers: [5, 6] }]]), 600)
  assert.ok(!morph.isDone(899) && morph.isDone(900), 'it keeps its time')
  morph.to(new Map([['', { from: null, numbers: [5, 6] }]]), 1000)
  assert.ok(morph.isDone(1000))
})

test('nothing jumps while the roots move, whenever they are told to show something else', () => {
  const random = seeded(5)
  const { line, ...knowledge } = walker(3, 20)
  const folded = (_, target) => target
  const picture = ply => new Map([...layoutRoots(ways, { line: line.slice(0, ply), area: areas[0], ...knowledge })]
    .map(([id, { from, x, y }]) => [id, { from, numbers: [x, y] }]))
  const morph = new Morph(900, folded)
  morph.to(picture(0), 0)
  let now = 0
  let last = morph.at(now)
  for (let i = 0; i < 25; i++) {
    morph.to(picture(Math.floor(random() * (line.length + 1))), now)
    for (let left = random() * 1200; left > 0; left -= 2) {
      const next = morph.at(now += 2)
      for (const [id, { numbers: [x, y] }] of next) {
        const before = last.get(id)
        if (before) assert.ok(Math.hypot(x - before.numbers[0], y - before.numbers[1]) < 8, `${id} jumps at ${now} ms`)
      }
      last = next
    }
  }
})
