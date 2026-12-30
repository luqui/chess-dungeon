import test from 'node:test'
import assert from 'node:assert/strict'
import { Engine, Ranking } from '../engine.js'
import { seeded } from './fixture.js'

const read = rows => {
  const ranking = new Ranking()
  for (const [rank, score, uci] of rows) {
    ranking.read(`info depth 9 seldepth 9 multipv ${rank} score ${score} nodes 1 time 1 pv ${uci} a7a6`)
  }
  return ranking.latest
}
const full = [[1, 'cp 30', 'e2e4'], [2, 'cp 20', 'd2d4'], [3, 'mate -2', 'g2g4']]
const graded = { e2e4: 30, d2d4: 20, g2g4: -10000 }

test('a partial or inexact report never replaces or mixes with a full one', () => {
  assert.deepEqual(read(full), graded)
  assert.deepEqual(read([...full, [1, 'cp 25', 'd2d4'], [2, 'cp 24', 'e2e4']]), graded)
  assert.deepEqual(read([...full, [1, 'cp 25', 'd2d4'], [2, 'cp 24 upperbound', 'e2e4'], [3, 'mate -2', 'g2g4']]), graded)
})

// An engine that reports one level deeper at each tick, and only tells the right eval at its last. A position's name is its eval.
function slowEngine() {
  const finished = []
  let search = null
  const answer = () => {
    const { key } = search
    search = null
    engine.receive('bestmove e2e4')
    return key
  }
  const engine = new Engine(command => {
    const [word, , key] = command.split(' ')
    if (word === 'position') search = { key, depth: 0 }
    if (word === 'stop' && search) answer()
  })
  const tick = () => {
    if (!search) return
    const isLast = ++search.depth === 4
    engine.receive(`info depth ${search.depth} multipv 1 score cp ${isLast ? search.key : -1} nodes 1 pv e2e4`)
    if (isLast) finished.push(answer())
  }
  return { engine, tick, finished, get isBusy() { return !!search } }
}

test('idle searches give way to others at once, and still give full answers', async () => {
  for (let seed = 1; seed <= 50; seed++) {
    const random = seeded(seed * 7919)
    const slow = slowEngine()
    const asked = []
    const waiting = new Set()
    for (let i = 0; i < 12; i++) {
      const [key, isIdle] = [String(100 + i), random() < 0.5]
      if (!isIdle) waiting.add(key)
      asked.push(slow.engine.grade(key, { lines: 1, nodes: 1, isIdle }).then(evals => assert.deepEqual(evals, { e2e4: Number(key) }, `seed ${seed}`)))
      for (let ticks = Math.floor(random() * 7); ticks--;) {
        const before = slow.finished.length
        slow.tick()
        const [done] = slow.finished.slice(before)
        if (done && !waiting.delete(done)) assert.equal(waiting.size, 0, `seed ${seed}: ${done} came before others`)
      }
    }
    while (slow.isBusy) slow.tick()
    await Promise.all(asked)
    assert.equal(slow.finished.length, 12)
  }
})
