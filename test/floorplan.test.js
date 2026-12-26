import test from 'node:test'
import assert from 'node:assert/strict'
import { squarify } from '../squarify.js'
import { ROOM_AREA, finalRooms, footprint, layoutPlan, movesBetween, newlyCleared, whereabouts } from '../floorplan.js'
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

test('the dungeon grows room by room, and is drawn smaller only once it fills the panel', () => {
  const panel = { x: 0, y: 0, width: 350, height: 120 }
  const capacity = area(panel) / ROOM_AREA
  assert.ok(capacity > 30 && capacity < 100, `${capacity} rooms fill a phone`)
  for (let rooms = 1; rooms < 200; rooms++) {
    const ground = footprint(rooms, panel)
    near(area(ground), Math.min(rooms * ROOM_AREA, area(panel)), `${rooms} rooms`)
    near(overlap(ground, panel), area(ground), `${rooms} rooms within the panel`)
    near(ground.x + ground.width / 2, 175, 'centred')
  }
})

test('a room moves from where it was, and a new one from the room it was part of', () => {
  const room = (key, share, ...rooms) => ({ key, share, rooms })
  const [small, large] = [{ x: 10, y: 10, width: 40, height: 30 }, { x: 0, y: 0, width: 300, height: 100 }]
  const before = layoutPlan(room('start', 1, room('e5', 0.6), room('c5', 0.4)), small)
  const after = layoutPlan(room('start', 1, room('e5', 0.6, room('Nc6', 0.7), room('Nf6', 0.3)), room('c5', 0.4)), large)
  const boxOf = (layout, key) => finalRooms(layout).find(r => r.node.key === key)?.box
  const moves = new Map(movesBetween(before, after).map(({ room: { node, box }, from, to }) => {
    const [sx, sy] = [from.width / to.width, from.height / to.height]
    return [node.key, { x: from.x + (box.x - to.x) * sx, y: from.y + (box.y - to.y) * sy, width: box.width * sx, height: box.height * sy }]
  }))
  assert.deepEqual([...moves.keys()].sort(), ['Nc6', 'Nf6', 'c5'])
  for (const side of ['x', 'y', 'width', 'height']) near(moves.get('c5')[side], boxOf(before, 'c5')[side], side)
  const [a, b] = [moves.get('Nc6'), moves.get('Nf6')]
  for (const part of [a, b]) near(overlap(part, boxOf(before, 'e5')), area(part), 'inside the room it was part of')
  near(overlap(a, b), 0, 'the parts are apart')
})

test('only rooms won since are newly cleared, not the parts of a room that was', () => {
  const room = (key, state, ...rooms) => ({ key, state, share: 1, rooms })
  const layout = plan => layoutPlan(plan, { x: 0, y: 0, width: 100, height: 100 })
  const before = layout(room('start', 'cleared', room('old', 'cleared'), room('lost', 'entered'), room('wing', 'cleared', room('x', 'dark'))))
  const after = layout(room('start', 'cleared',
    room('old', 'cleared', room('part', 'cleared'), room('unseen', 'dark')),
    room('lost', 'cleared'),
    room('wing', 'cleared', room('x', 'dark'), room('added', 'cleared'))))
  assert.deepEqual(newlyCleared(before, after).map(r => r.node.key), ['lost', 'added'])
  assert.deepEqual(newlyCleared(after, after), [])
})
