import test from 'node:test'
import assert from 'node:assert/strict'
import { Explorer } from '../explorer.js'
import { layoutTree } from '../treelayout.js'
import { START, applyUci } from '../book.js'
import { at, makeBook, memoryStorage } from './fixture.js'

const history = (...line) => {
  let key = START
  return line.map(uci => { const from = key; key = applyUci(from, uci).key; return { from, uci, key } })
}
const empty = makeBook({})

test('games persist, counted separately for each colour', () => {
  const storage = memoryStorage()
  const explorer = new Explorer(storage, empty)
  explorer.record('w', history('e2e4'))
  explorer.record('w', history('e2e4', 'e7e5'), { start: 1, result: 'won' })
  explorer.record('w', history('e2e4', 'c7c5'), { result: 'lost' })
  const reopened = new Explorer(storage, empty)
  assert.deepEqual(['w', 'b'].map(c => reopened.count(c, START, 'e2e4')), [2, 0])
  assert.deepEqual([reopened.wins('w'), reopened.wins('b')], [1, 0])
})

test('progress saved by the first version is kept, with the opponent moves restored', () => {
  const reply = { games: 1, cp: 0, next: { g1f3: { cp: 0, games: 1, next: {} } } }
  const book = makeBook({ e2e4: { cp: 0, games: 1, next: { e7e5: reply, c7c5: reply } } })
  const legacy = { [START]: { e2e4: 3 }, [at('e2e4', 'e7e5')]: { g1f3: 2 }, [at('e2e4')]: { e7e5: 4 } }
  const explorer = new Explorer(memoryStorage({ 'openings-progress': JSON.stringify(legacy) }), book)
  assert.deepEqual(explorer.edges('w'), {
    [START]: { e2e4: 3 }, [at('e2e4')]: { e7e5: 2 }, [at('e2e4', 'e7e5')]: { g1f3: 2 },
  })
  assert.deepEqual(explorer.edges('b'), { [START]: { e2e4: 4 }, [at('e2e4')]: { e7e5: 4 } })
})

test('the layout places each position once, and branches never overlap', () => {
  const explorer = new Explorer(memoryStorage(), empty)
  for (const line of [['e2e4', 'e7e5'], ['d2d4', 'g8f6', 'c2c4'], ['c2c4', 'g8f6', 'd2d4'], ['e2e4', 'c7c5']]) {
    explorer.record('w', history(...line))
  }
  const { nodes, links, depth, rows } = layoutTree(explorer.edges('w'), START)
  assert.deepEqual([nodes.size, links.length, depth, rows], [9, 9, 3, 4])
  const spots = [...nodes.values()].map(n => `${n.depth},${n.row}`)
  assert.equal(new Set(spots).size, spots.length)
})

test('lost lines are remembered until a game through them is won', () => {
  const explorer = new Explorer(memoryStorage(), empty)
  explorer.record('w', history('e2e4', 'e7e5'), { result: 'lost' })
  explorer.record('w', history('e2e4', 'c7c5'), { result: 'won' })
  const toLoss = [START, at('e2e4'), at('e2e4', 'e7e5')]
  assert.deepEqual([...explorer.towardLosses('w')].sort(), toLoss.sort())
  assert.equal(explorer.towardLosses('b').size, 0)
  explorer.record('w', history('e2e4', 'e7e5', 'g1f3'))
  assert.equal(explorer.towardLosses('w').size, 3, 'getting past it is not enough')
  explorer.record('w', history('e2e4', 'e7e5', 'g1f3', 'f7f6'), { result: 'won' })
  assert.equal(explorer.towardLosses('w').size, 0)
})

test('looking for losses copes with positions that repeat', () => {
  const explorer = new Explorer(memoryStorage(), empty)
  explorer.record('w', history('g1f3', 'g8f6', 'f3g1', 'f6g8', 'e2e4'), { result: 'lost' })
  assert.equal(explorer.towardLosses('w').size, 5)
})

test('the map remembers the weakest opponent to play each reply, and levels only rise along a line', () => {
  const storage = memoryStorage()
  const explorer = new Explorer(storage, empty)
  explorer.record('w', history('e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6'), { level: 3 })
  explorer.record('w', history('e2e4', 'e7e5', 'g1f3', 'g8f6'), { level: 5 })
  explorer.record('w', history('e2e4', 'e7e5', 'g1f3', 'g8f6', 'f3e5', 'd7d6'), { level: 2 })
  const { edges, levels } = new Explorer(storage, empty).trees.w
  assert.deepEqual(levels[at('e2e4')], { e7e5: 2 })
  assert.deepEqual(levels[at('e2e4', 'e7e5', 'g1f3')], { b8c6: 3, g8f6: 2 })
  const { nodes } = layoutTree(edges, START, levels)
  const levelAfter = (...line) => nodes.get(at(...line)).level
  assert.deepEqual([levelAfter('e2e4'), levelAfter('e2e4', 'e7e5', 'g1f3')], [0, 2])
  assert.equal(levelAfter('e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5'), 3)
  explorer.record('w', history('e2e4', 'e7e5'), { level: 1 })
  explorer.record('w', history('e2e4', 'c7c5', 'g1f3', 'd7d6'), { level: 4 })
  explorer.record('w', history('e2e4', 'c7c5', 'g1f3', 'd7d6', 'd2d4', 'c5d4'), { start: 4, level: 1 })
  const { nodes: later } = layoutTree(explorer.edges('w'), START, explorer.levels('w'))
  assert.equal(later.get(at('e2e4', 'c7c5', 'g1f3', 'd7d6', 'd2d4', 'c5d4')).level, 4)
})

test('forgetting leaves nothing behind, not even progress from the first version', () => {
  const storage = memoryStorage({ 'openings-progress': JSON.stringify({ [START]: { e2e4: 3 } }) })
  const explorer = new Explorer(storage, empty)
  explorer.record('b', history('e2e4', 'e7e5'), { result: 'won', level: 2 })
  explorer.forget()
  assert.deepEqual(new Explorer(storage, empty).trees, new Explorer(memoryStorage(), empty).trees)
})
