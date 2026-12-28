import test from 'node:test'
import assert from 'node:assert/strict'
import { START, turnOf } from '../book.js'
import { goodOptions } from '../judgement.js'
import { BEST, BRILLIANT, GOOD } from '../merit.js'
import { at } from './fixture.js'
import { book, walker } from './walker.js'

const uciOf = ({ uci }) => uci
const sorted = list => [...list].sort()

test('a hall of the trainee has a door for each good move, and only those that they found are open', () => {
  for (const color of ['w', 'b']) for (let seed = 1; seed <= 6; seed++) {
    const { castle, explorer, dungeon, lines } = walker(seed, 12, { color, wander: 0.2 })
    for (const line of lines) for (let ply = 0; ply <= line.length; ply++) {
      const key = at(...line.slice(0, ply))
      const doors = castle.doors(key)
      const played = Object.keys(explorer.edges(color)[key] ?? {})
      assert.deepEqual(sorted(doors.filter(d => d.isOpen).map(uciOf)), sorted(played))
      for (const door of doors) assert.equal(door.isCleared, door.isOpen && dungeon.isCleared(door.key))
      if (turnOf(key) !== color || !book.has(key)) continue
      const good = goodOptions(book, key, 150).map(uciOf)
      assert.deepEqual(sorted(doors.map(uciOf)), sorted(new Set([...good, ...played])))
    }
  }
})

test('doors keep their order whatever the trainee learns, and it does not tell which moves are better', () => {
  const [novice, expert] = [walker(3, 1).castle, walker(3, 60).castle]
  let first = 0
  const halls = Object.keys(book.positions).filter(key => turnOf(key) === 'w' && book.theory(key).length).slice(0, 800)
  for (const key of halls) {
    const [few, many] = [novice, expert].map(castle => castle.doors(key).map(uciOf))
    assert.deepEqual(many.filter(uci => few.includes(uci)), few.filter(uci => many.includes(uci)))
    const best = goodOptions(book, key, 150).reduce((a, b) => (b.cp > a.cp ? b : a)).uci
    first += (few.indexOf(best) + 0.5) / few.length
  }
  assert.ok(Math.abs(first / halls.length - 0.5) < 0.04, `the best move is at ${first / halls.length}`)
})

test('a door tells of the best that can be earned by its move, or in the next room behind it', () => {
  const { castle, dungeon, explorer } = walker(1, 0)
  const line = ['e2e4', 'e7e5', 'g1f3', 'b8c6']
  const history = line.map((uci, i) => ({ from: at(...line.slice(0, i)), uci, key: at(...line.slice(0, i + 1)) }))
  explorer.record('w', history)
  dungeon.clear(history)
  const [first, second] = [at(...line.slice(0, 2)), at(...line)]
  const lootAt = (key, uci, more) => castle.doors(key, more).find(d => d.uci === uci).loot
  dungeon.appraise(second, BRILLIANT)
  assert.equal(lootAt(at(...line.slice(0, 3)), 'b8c6'), BRILLIANT, 'behind the reply')
  assert.equal(lootAt(first, 'g1f3'), BRILLIANT, 'and behind the move before it')
  assert.equal(lootAt(at('e2e4'), 'e7e5'), 0, 'but not any further away')
  const merits = { f1b5: GOOD, h2h3: BRILLIANT }
  const doors = castle.doors(second, { merits })
  assert.deepEqual([doors.find(d => d.uci === 'h2h3').isOpen, lootAt(second, 'h2h3', { merits })], [false, BRILLIANT], 'a move outside the book')
  dungeon.earn(history, BRILLIANT)
  assert.equal(lootAt(at(...line.slice(0, 3)), 'b8c6'), 0, 'until it is earned')
  assert.equal(castle.doors(second, { merits }).find(d => d.uci === 'h2h3').loot, 0)
})

test('dropped loot shows on each door that leads there, and on no other', async () => {
  const { castle: before, dungeon, explorer } = walker(5, 10)
  const line = ['e2e4', 'c7c5', 'g1f3', 'd7d6']
  const history = line.map((uci, i) => ({ from: at(...line.slice(0, i)), uci, key: at(...line.slice(0, i + 1)) }))
  explorer.record('w', history)
  dungeon.earn([], BEST)
  dungeon.reach(history)
  await dungeon.die(history)
  const castle = new before.constructor({ ...before, dungeon, explorer })
  for (let ply = 0; ply <= line.length; ply++) {
    assert.deepEqual(castle.doors(at(...line.slice(0, ply))).filter(d => d.hasGrave).map(uciOf), line.slice(ply, ply + 1))
  }
  assert.ok(castle.doors(START).length > 1)
})
