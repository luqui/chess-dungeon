import test from 'node:test'
import assert from 'node:assert/strict'
import { randomFrom } from '../chance.js'
import { partition } from '../partition.js'
import { noiseTile } from '../fog.js'
import { seeded } from './fixture.js'

const area = b => b.width * b.height
const overlap = (a, b) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
const near = (a, b, message) => assert.ok(Math.abs(a - b) < 1e-6, `${message}: ${a} is not ${b}`)

test('a partition tiles a box, in proportion to the weights', () => {
  const random = seeded(7919)
  for (let round = 0; round < 100; round++) {
    const weights = Array.from({ length: 1 + Math.floor(random() * 12) }, () => random() ** 3 + 1e-4)
    const box = { x: 3, y: 5, width: 10 + 300 * random(), height: 10 + 300 * random() }
    const total = weights.reduce((a, b) => a + b)
    const boxes = partition(weights, box, random)
    boxes.forEach((b, i) => {
      near(area(b) / area(box), weights[i] / total, `round ${round}, area ${i}`)
      near(overlap(b, box), area(b), `round ${round}, ${i} within the box`)
      for (const c of boxes.slice(0, i)) near(overlap(b, c), 0, `round ${round}, overlap`)
    })
  }
})

test('a partition is irregular, though made of rooms rather than corridors, and always the same', () => {
  const box = { x: 0, y: 0, width: 140, height: 100 }
  const corners = new Set()
  const stretches = []
  for (let round = 0; round < 200; round++) {
    const random = seeded(7919 * (round + 1))
    const weights = Array.from({ length: 4 + Math.floor(random() * 20) }, () => random() ** 3 + 0.02)
    const boxes = partition(weights, box, randomFrom(`round ${round}`))
    assert.deepEqual(boxes, partition(weights, box, randomFrom(`round ${round}`)))
    const largest = boxes[weights.indexOf(Math.max(...weights))]
    corners.add([largest.x + largest.width / 2 < 70, largest.y + largest.height / 2 < 50].join())
    stretches.push(...boxes.map(b => Math.max(b.width / b.height, b.height / b.width)))
  }
  assert.equal(corners.size, 4, 'the largest can be in any corner')
  stretches.sort((a, b) => a - b)
  assert.ok(stretches[Math.floor(0.8 * stretches.length)] > 1.7, 'not all are square')
  assert.ok(stretches[Math.floor(0.5 * stretches.length)] < 2)
  assert.ok(stretches[Math.floor(0.95 * stretches.length)] < 5)
  const columns = new Set(partition(Array(30).fill(1), box, randomFrom('equal')).map(b => b.x.toFixed(3)))
  assert.ok(columns.size > 8, 'equal weights do not make a grid')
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
