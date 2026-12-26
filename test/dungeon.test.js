import test from 'node:test'
import assert from 'node:assert/strict'
import { Dungeon, FLOORS, WINS_TO_DESCEND } from '../dungeon.js'
import { START, applyUci } from '../book.js'
import { at, memoryStorage, seeded } from './fixture.js'

const history = (...line) => {
  let key = START
  return line.map(uci => { const from = key; key = applyUci(from, uci).key; return { from, uci, key } })
}
const won = (dungeon, ...line) => dungeon.won('w', history(...line))
const lost = (dungeon, ...line) => dungeon.lost('w', history(...line), { uci: 'g2g4', san: 'g4' })
const descend = dungeon => Array.from({ length: WINS_TO_DESCEND }, () => won(dungeon, 'd2d4')).at(-1)

test('enough wins open the stairs to a stronger opponent', () => {
  const dungeon = new Dungeon(memoryStorage())
  const { rating } = dungeon.floor
  for (let i = 1; i < WINS_TO_DESCEND; i++) assert.equal(won(dungeon, 'd2d4'), 'won')
  assert.equal(won(dungeon, 'd2d4'), 'descended')
  assert.ok(dungeon.floor.rating > rating)
  assert.equal(dungeon.wins, 0)
})

test('a loss drops you a floor, and a win through the position that beat you brings you back', () => {
  const storage = memoryStorage()
  const dungeon = new Dungeon(storage)
  descend(dungeon)
  assert.equal(lost(dungeon, 'e2e4', 'e7e5'), 'fell')
  const reopened = new Dungeon(storage)
  assert.equal(reopened.depth, 0)
  assert.deepEqual(reopened.blockader,
    { color: 'w', key: at('e2e4', 'e7e5'), line: ['e2e4', 'e7e5'], move: { uci: 'g2g4', san: 'g4' } })
  assert.equal(won(reopened, 'e2e4', 'c7c5'), 'won')
  assert.equal(reopened.depth, 0, 'the blockader was not on the way')
  assert.equal(won(reopened, 'e2e4', 'e7e5', 'g1f3'), 'descended')
  assert.deepEqual([reopened.depth, reopened.blockader], [1, null])
})

test('one win beats every blockader it passes, but only those of its colour', () => {
  const dungeon = new Dungeon(memoryStorage())
  descend(dungeon); descend(dungeon)
  lost(dungeon, 'e2e4', 'e7e5'); lost(dungeon, 'e2e4', 'e7e5')
  dungeon.won('b', history('e2e4', 'e7e5', 'g1f3'))
  assert.deepEqual([dungeon.depth, !!dungeon.blockader], [0, true])
  won(dungeon, 'e2e4', 'e7e5', 'g1f3')
  assert.deepEqual([dungeon.depth, dungeon.blockader], [1, null])
})

test('losing on the top floor is no shortcut down', () => {
  const dungeon = new Dungeon(memoryStorage())
  won(dungeon, 'd2d4')
  assert.equal(lost(dungeon, 'e2e4'), 'stayed')
  assert.deepEqual([dungeon.depth, dungeon.wins], [0, 0])
  assert.equal(won(dungeon, 'e2e4', 'e7e5'), 'won')
})

test('any run of results keeps to the dungeon, one floor at a time', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const random = seeded(seed * 7919)
    const dungeon = new Dungeon(memoryStorage())
    for (let i = 0; i < 100; i++) {
      const { depth, blockader } = dungeon
      const wins = random() < 0.75
      const result = wins ? won(dungeon, ...(blockader?.line ?? []), ...(blockader ? ['a2a3'] : ['d2d4'])) : lost(dungeon, 'e2e4', 'e7e5')
      const change = { won: 0, descended: 1, cleared: 0, fell: -1, stayed: 0 }[result]
      assert.equal(dungeon.depth, depth + change)
      assert.ok(FLOORS[dungeon.depth] && dungeon.wins < WINS_TO_DESCEND, `seed ${seed}`)
      if (result === 'cleared') assert.equal(depth, FLOORS.length - 1)
      if (!wins) assert.ok(dungeon.blockader)
    }
  }
})
