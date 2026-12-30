import test from 'node:test'
import assert from 'node:assert/strict'
import { FULL, Flame, MAGICAL, OUT, glowAt, lightOf } from '../flame.js'
import { MATE_CP } from '../engine.js'

const EVALS = Array.from({ length: 401 }, (_, i) => (i - 200) * 10)

test('the better the trainee stands, the brighter the flame', () => {
  for (const [i, cp] of EVALS.slice(1).entries()) assert.ok(glowAt(cp) >= glowAt(EVALS[i]), `at ${cp}`)
  assert.deepEqual([-MATE_CP, -500, 0, 300, MATE_CP].map(glowAt), [OUT, OUT, FULL, MAGICAL, MAGICAL])
})

test('the first pawns lost show the most', () => {
  const lost = pawns => glowAt(-100 * (pawns - 1)) - glowAt(-100 * pawns)
  for (const pawns of [1, 2, 3, 4]) assert.ok(lost(pawns) > lost(pawns + 1), `pawn ${pawns}`)
})

test('light grows with the glow all the way', () => {
  for (let glow = OUT; glow < MAGICAL; glow += 0.1) {
    const [less, more] = [lightOf(glow), lightOf(glow + 0.1)]
    assert.ok(more.reach > less.reach && more.dusk >= less.dusk, `at ${glow}`)
  }
})

test('a flame goes over to a new glow without a jump, wherever it was, and then is settled', () => {
  const flame = new Flame()
  let now = 1000
  let before = flame.at(now).glow
  for (const [target, ms] of [[OUT, 300], [MAGICAL, 700], [0.4, 5000], [FULL, 5000]]) {
    flame.go(target, now)
    for (const end = now + ms; now < end; now += 10) {
      const { glow } = flame.at(now)
      assert.ok(Math.abs(glow - before) < 0.05, `from ${before} to ${glow}`)
      before = glow
    }
    if (ms === 5000) assert.deepEqual([flame.at(now).glow, flame.isSettled(now)], [target, true])
  }
})

test('a flame gutters only as it falls, and being told the same again does not disturb it', () => {
  const flame = new Flame()
  const gutterAfter = (glow, start) => {
    flame.go(glow, start)
    flame.go(glow, start + 100)
    return flame.at(start + 200).gutter
  }
  assert.ok(gutterAfter(0.5, 0) > 0)
  assert.equal(gutterAfter(FULL, 10000), 0)
  assert.equal(flame.at(20000).gutter, 0)
})

test('a new flame can start at any glow', () => {
  const flame = new Flame()
  flame.go(OUT, 0, true)
  assert.deepEqual([flame.at(0).glow, flame.isSettled(0)], [OUT, true])
})
