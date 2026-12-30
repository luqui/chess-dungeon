import test from 'node:test'
import assert from 'node:assert/strict'
import { SPREAD_MS, departures, pathBetween } from '../flight.js'
import { randomFrom } from '../chance.js'

test('things set off one after another, and many take no longer than the spread', () => {
  for (let count = 1; count <= 100; count++) {
    const delays = departures(count)
    assert.equal(delays.length, count)
    assert.ok(delays.every((delay, i) => !i || delay > delays[i - 1]))
    assert.ok(delays.at(-1) - delays[0] <= SPREAD_MS)
  }
})

test('a path leads from one point to the other, on and on, and never strays far from the straight one', () => {
  const random = randomFrom('flight')
  const point = () => ({ x: random() * 2000, y: random() * 1200 })
  const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-6
  for (let i = 0; i < 300; i++) {
    const [from, to] = [point(), point()]
    const length = Math.hypot(to.x - from.x, to.y - from.y)
    const at = pathBetween(from, to)
    assert.ok(near(at(0), from) && near(at(1), to))
    let way = 0
    for (let time = 0; time <= 1; time += 0.05) {
      const { x, y } = at(time)
      const done = (x - from.x) / (to.x - from.x)
      assert.ok(done >= way - 1e-9 && done <= 1 + 1e-9)
      const above = from.y + done * (to.y - from.y) - y
      assert.ok(above >= -1e-6 && above <= length / 4)
      way = done
    }
  }
})
