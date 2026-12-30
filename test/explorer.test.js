import test from 'node:test'
import assert from 'node:assert/strict'
import { Explorer } from '../explorer.js'
import { START, historyOf } from '../book.js'
import { at, makeBook, memoryStorage } from './fixture.js'

const history = (...line) => historyOf(line)
const empty = makeBook({})

test('games persist, counted separately for each colour', () => {
  const storage = memoryStorage()
  const explorer = new Explorer(storage, empty)
  explorer.record('w', history('e2e4'))
  explorer.record('w', history('e2e4', 'e7e5'), { start: 1, result: 'won' })
  explorer.record('w', history('e2e4', 'c7c5'), { result: 'lost' })
  const reopened = new Explorer(storage, empty)
  assert.deepEqual(['w', 'b'].map(c => reopened.count(c, START, 'e2e4')), [2, 0])
  assert.deepEqual([reopened.ends('w'), reopened.ends('b')], [{ [at('e2e4', 'e7e5')]: 'won', [at('e2e4', 'c7c5')]: 'lost' }, {}])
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

test('the weakest opponent to play each reply is remembered', () => {
  const storage = memoryStorage()
  const explorer = new Explorer(storage, empty)
  explorer.record('w', history('e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6'), { level: 3 })
  explorer.record('w', history('e2e4', 'e7e5', 'g1f3', 'g8f6'), { level: 5 })
  explorer.record('w', history('e2e4', 'e7e5', 'g1f3', 'g8f6', 'f3e5', 'd7d6'), { level: 2 })
  const levels = new Explorer(storage, empty).levels('w')
  assert.deepEqual(levels, { [at('e2e4')]: { e7e5: 2 }, [at('e2e4', 'e7e5', 'g1f3')]: { b8c6: 3, g8f6: 2 }, [at('e2e4', 'e7e5', 'g1f3', 'g8f6', 'f3e5')]: { d7d6: 2 }, [at('e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5')]: { a7a6: 3 } })
})

test('forgetting leaves nothing behind, not even progress from the first version', () => {
  const storage = memoryStorage({ 'openings-progress': JSON.stringify({ [START]: { e2e4: 3 } }) })
  const explorer = new Explorer(storage, empty)
  explorer.record('b', history('e2e4', 'e7e5'), { result: 'won', level: 2 })
  explorer.forget()
  assert.deepEqual(new Explorer(storage, empty).trees, new Explorer(memoryStorage(), empty).trees)
})
