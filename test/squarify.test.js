import test from 'node:test'
import assert from 'node:assert/strict'
import { squarify } from '../squarify.js'
import { noiseTile } from '../fog.js'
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

test('the fog has no seams when its tile repeats', () => {
  const size = 64
  const tile = noiseTile(size, seeded(7919))
  assert.ok(tile.every(v => v >= 0 && v <= 1))
  const at = (x, y) => tile[(y % size) * size + (x % size)]
  const steps = x => Array.from({ length: size }, (_, y) => Math.abs(at(x, y) - at(x + 1, y)))
  const roughest = Math.max(...Array.from({ length: size - 1 }, (_, x) => Math.max(...steps(x))))
  assert.ok(Math.max(...steps(size - 1)) <= roughest * 1.5)
  assert.ok(Math.max(...tile) - Math.min(...tile) > 0.3, 'it is patchy')
})
