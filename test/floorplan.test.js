import test from 'node:test'
import assert from 'node:assert/strict'
import { squarify } from '../squarify.js'
import { layoutPlan, whereabouts } from '../floorplan.js'
import { seeded } from './fixture.js'

const area = b => b.width * b.height
const overlap = (a, b) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
const near = (a, b, message) => assert.ok(Math.abs(a - b) < 1e-6, `${message}: ${a} is not ${b}`)

test('squarify tiles a box, in proportion to the weights', () => {
  const random = seeded(7919)
  for (let round = 0; round < 100; round++) {
    const weights = Array.from({ length: 1 + Math.floor(random() * 12) }, () => random() ** 3 + 1e-4)
    const box = { x: 3, y: 5, width: 10 + 300 * random(), height: 10 + 300 * random() }
    const total = weights.reduce((a, b) => a + b)
    const boxes = squarify(weights, box)
    boxes.forEach((b, i) => {
      near(area(b) / area(box), weights[i] / total, `round ${round}, area ${i}`)
      near(overlap(b, box), area(b), `round ${round}, ${i} within the box`)
      for (const c of boxes.slice(0, i)) near(overlap(b, c), 0, `round ${round}, overlap`)
    })
  }
  const squares = squarify(Array(16).fill(1), { x: 0, y: 0, width: 100, height: 100 })
  assert.ok(squares.every(b => Math.max(b.width / b.height, b.height / b.width) < 1.7), 'rooms, not corridors')
})

function randomPlan(random, share = 1, depth = 0, name = 'r') {
  const size = depth < 4 && random() < 0.8 ? 1 + Math.floor(random() * 4) : 0
  const weights = Array.from({ length: size }, () => 0.1 + random())
  const total = weights.reduce((a, b) => a + b, 0)
  return { key: name, share, rooms: weights.map((w, i) => randomPlan(random, w / total, depth + 1, name + i)) }
}

test('a wing holds the rooms beyond it, and a room is as large as its chance', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const plan = randomPlan(seeded(seed * 7919))
    const box = { x: 0, y: 0, width: 360, height: 130 }
    const check = (wing, chance, walls) => {
      if (!walls) near(area(wing.box) / area(box), chance, `seed ${seed}, ${wing.node.key}`)
      for (const room of wing.rooms) {
        near(overlap(room.box, wing.box), area(room.box), `seed ${seed}, ${room.node.key} within its wing`)
        check(room, chance * room.node.share, walls)
      }
    }
    check(layoutPlan(plan, box, () => 0), 1, false)
    check(layoutPlan(plan, box), 1, true)
  }
})

test('you are in the deepest wing that your line has entered', () => {
  const room = (key, ...rooms) => ({ key, share: 1, rooms })
  const layout = layoutPlan(room('start', room('e4', room('e5', room('Nf3')), room('c5')), room('d4')),
    { x: 0, y: 0, width: 100, height: 100 })
  const at = (...path) => whereabouts(layout, path).node.key
  assert.equal(at('start'), 'start')
  assert.equal(at('start', 'e4', 'c5'), 'c5')
  assert.equal(at('start', 'e4', 'e5', 'Bc4', 'Nc6'), 'e5', 'an answer that is not on the map')
  assert.equal(at('start', 'b3', 'e5'), 'start', 'a wing must be entered through its own door')
})
