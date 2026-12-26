import test from 'node:test'
import assert from 'node:assert/strict'
import { Dungeon, GOAL, LIVES, newlyCleared } from '../dungeon.js'
import { levelInfo } from '../levels.js'
import { START, applyUci, boardAt } from '../book.js'
import { memoryStorage, seeded } from './fixture.js'

const history = line => {
  let key = START
  return line.map(uci => { const from = key; key = applyUci(from, uci).key; return { from, uci, key } })
}
const after = line => line.length && history(line).at(-1).key
// White always answers alike, and Black has the same few replies everywhere.
const ANSWERS = ['e2e4', 'd2d3', 'a2a3', 'h2h3', 'c2c3', 'b2b3', 'f2f3', 'g2g3', 'a3a4', 'h3h4']
const REPLIES = { a7a6: 0.5, b7b6: 0.3, c7c6: 0.15, d7d6: 0.05 }
const replies = async (rating, line) => {
  const legal = boardAt(line.length ? after(line) : START).moves({ verbose: true }).map(m => m.lan)
  const left = Object.entries(REPLIES).filter(([uci]) => legal.includes(uci))
  const total = left.reduce((sum, [, p]) => sum + p, 0)
  return Object.fromEntries(left.map(([uci, p]) => [uci, p / total]))
}
const dungeonOf = (storage = memoryStorage(), predict = replies) => new Dungeon(storage, 'w', predict)

// Every line that a level leads to, with how likely the opponent is to choose it.
async function lines(level, line = [ANSWERS[0]], reach = 1, chance = 1) {
  const open = Object.entries(await replies(level.rating, line)).filter(([, p]) => p * reach >= level.cutoff)
  if (!open.length) return [{ line, chance }]
  const total = open.reduce((sum, [, p]) => sum + p, 0)
  const deeper = open.map(([uci, p]) => lines(level, [...line, uci, ANSWERS[(line.length + 1) / 2]], reach * p, chance * p / total))
  return (await Promise.all(deeper)).flat()
}

test('clearance is the chance that the opponent stays in lines you have beaten', async () => {
  for (const number of [1, 3, 6]) {
    const storage = memoryStorage()
    const random = seeded(number * 7919)
    const all = await lines(levelInfo(number))
    assert.ok(Math.abs(all.reduce((sum, l) => sum + l.chance, 0) - 1) < 1e-9)
    storage.setItem('openings-dungeon-w', JSON.stringify({ level: number, goal: 2, fallen: [], rooms: {}, replies: {} }))
    const dungeon = dungeonOf(storage)
    assert.equal(await dungeon.clearance(), 0)
    // Lines that transpose share rooms, so a line is beaten once all its rooms are.
    const beaten = new Set([START])
    for (let i = 0; i < 12; i++) {
      const { line } = all[Math.floor(random() * all.length)]
      await dungeon.won(history([...line, 'g7g6']))
      history(line).forEach(h => beaten.add(h.key))
      const expected = all.filter(l => history(l.line).every(h => beaten.has(h.key))).reduce((sum, l) => sum + l.chance, 0)
      assert.ok(Math.abs(await dungeon.clearance() - expected) < 1e-3, `level ${number}, win ${i}`)
    }
  }
})

test('enough clearance opens the next level, with a stronger opponent and more doors', async () => {
  const storage = memoryStorage()
  const dungeon = dungeonOf(storage)
  const { rating, cutoff } = dungeon.level
  let events = []
  for (const { line } of (await lines(dungeon.level)).sort((a, b) => b.chance - a.chance)) {
    const { event, cleared } = await dungeon.won(history(line))
    events.push(event)
    assert.equal(event === 'rose', cleared >= GOAL)
    if (event === 'rose') break
  }
  assert.equal(events.at(-1), 'rose')
  assert.ok(dungeon.level.number === 2 && dungeon.level.rating > rating && dungeon.level.cutoff < cutoff)
  assert.equal(dungeonOf(storage).level.number, 2)
  assert.ok(await dungeon.clearance() < 1, 'there is more to clear')
})

test('levels never run out', () => {
  const levels = [1, 5, 9, 10, 30].map(levelInfo)
  assert.ok(levels.every(l => l.name && l.rating && l.cutoff > 0))
  assert.ok(levels.every((l, i) => !i || l.cutoff < levels[i - 1].cutoff))
})

test('a loss takes a life, and winning through the same line gives it back', async () => {
  const dungeon = dungeonOf()
  const [first, ...others] = await lines(dungeon.level)
  const second = others.find(({ line }) => !history(line).some(h => h.key === after(first.line)))
  assert.equal((await dungeon.lost(history(first.line))).event, 'lost')
  assert.equal(dungeon.lives, LIVES - 1)
  await dungeon.won(history(second.line))
  assert.equal(dungeon.lives, LIVES - 1, 'another line does not help')
  assert.equal((await dungeon.won(history([...first.line, 'g7g6']))).regained, 1)
  assert.equal(dungeon.lives, LIVES)
})

test('a line lost again must be cleared again', async () => {
  const dungeon = dungeonOf()
  const [{ line, chance }] = await lines(dungeon.level)
  await dungeon.won(history(line))
  assert.ok(Math.abs(await dungeon.clearance() - chance) < 1e-3)
  await dungeon.lost(history([...line, 'g7g6']))
  assert.equal(await dungeon.clearance(), 0)
})

test('an early blunder costs a life, but not the lines already cleared', async () => {
  const dungeon = dungeonOf()
  const [{ line, chance }] = await lines(dungeon.level)
  await dungeon.won(history(line))
  await dungeon.lost([])
  assert.equal(dungeon.lives, LIVES - 1)
  assert.ok(Math.abs(await dungeon.clearance() - chance) < 1e-3)
})

test('losing every life drops a level, with more of it to clear', async () => {
  const storage = memoryStorage()
  const dungeon = dungeonOf(storage)
  for (const { line } of await lines(levelInfo(1))) if (dungeon.level.number === 1) await dungeon.won(history(line))
  assert.equal(dungeon.level.number, 2)
  const results = []
  for (let i = 0; i < LIVES; i++) results.push((await dungeon.lost(history(['e2e4', 'a7a6']))).event)
  assert.deepEqual(results, [...Array(LIVES - 1).fill('lost'), 'fell'])
  assert.deepEqual([dungeon.level.number, dungeon.lives], [1, LIVES])
  assert.ok(dungeon.goal > GOAL && dungeon.goal <= 1 && await dungeon.clearance() < dungeon.goal)
  for (let i = 0; i < LIVES; i++) await dungeon.lost(history(['e2e4']))
  assert.equal(dungeon.level.number, 1, 'there is nothing below the first level')
})

test('the opponent opens only the doors of the level, and prefers those you have not cleared', async () => {
  const dungeon = dungeonOf()
  const weights = async () => Object.fromEntries((await dungeon.style(history(['e2e4']))).map(m => [m.uci, m.weight]))
  const fresh = await weights()
  assert.deepEqual(Object.keys(fresh), ['a7a6', 'b7b6', 'c7c6'], 'd6 is too rare for the first level')
  for (const { line } of await lines(dungeon.level)) if (line[1] === 'a7a6') await dungeon.won(history(line))
  const later = await weights()
  assert.ok(later.a7a6 > 0 && later.a7a6 < fresh.a7a6 && later.b7b6 === fresh.b7b6)
})

test('past the last door the opponent plays on like a person', async () => {
  const dungeon = dungeonOf()
  const [{ line }] = await lines(dungeon.level)
  const expected = await replies(dungeon.level.rating, line)
  assert.deepEqual(Object.fromEntries((await dungeon.style(history(line))).map(m => [m.uci, m.weight])), expected)
})

test('forgetting returns to an untouched first level', async () => {
  const storage = memoryStorage()
  const dungeon = dungeonOf(storage)
  for (const { line } of await lines(dungeon.level)) if (dungeon.level.number === 1) await dungeon.won(history(line))
  await dungeon.lost(history(['e2e4']))
  dungeon.forget()
  assert.deepEqual(dungeonOf(storage).state, dungeonOf().state)
})

const finalRooms = (node, chance = 1) =>
  node.rooms.length ? node.rooms.flatMap(r => finalRooms(r, chance * r.share)) : [{ ...node, chance }]

test('the plan has a room for every line of the level, as likely as the line', async () => {
  const storage = memoryStorage()
  storage.setItem('openings-dungeon-w', JSON.stringify({ level: 3, goal: 2 }))
  const dungeon = dungeonOf(storage)
  const all = await lines(dungeon.level)
  for (const { line } of all) await dungeon.won(history([...line, 'g7g6']))
  const rooms = finalRooms(await dungeon.plan())
  assert.deepEqual(rooms.map(r => [r.key, r.chance.toFixed(3)]).sort(), all.map(l => [after(l.line), l.chance.toFixed(3)]).sort())
  assert.ok(rooms.every(r => r.state === 'cleared'))
})

test('the plan tells cleared, entered and dark rooms apart, and marks where lives were lost', async () => {
  const dungeon = dungeonOf()
  assert.deepEqual((await dungeon.plan()).state, 'dark')
  const [first, ...others] = await lines(dungeon.level)
  const second = others.find(({ line }) => !history(line).some(h => h.key === after(first.line)))
  await dungeon.won(history([...first.line, 'g7g6']))
  await dungeon.lost(history([...second.line, 'g7g6']))
  const rooms = finalRooms(await dungeon.plan())
  const roomOf = line => rooms.find(r => r.key === after(line))
  assert.deepEqual([roomOf(first.line).state, roomOf(first.line).fallen], ['cleared', false])
  assert.deepEqual([roomOf(second.line).state, roomOf(second.line).fallen], ['entered', true])
  assert.ok(rooms.some(r => r.state === 'dark'))
})

test('only rooms won since are newly cleared, not the parts of a room that was', () => {
  const room = (uci, state, ...rooms) => ({ uci, state, rooms })
  const before = room(null, 'cleared', room('old', 'cleared'), room('lost', 'entered'), room('wing', 'cleared', room('x', 'dark')))
  const after = room(null, 'cleared',
    room('old', 'cleared', room('part', 'cleared'), room('unseen', 'dark')),
    room('lost', 'cleared'),
    room('wing', 'cleared', room('x', 'dark'), room('added', 'cleared')))
  assert.deepEqual(newlyCleared(before, after).map(r => r.uci), ['lost', 'added'])
  assert.deepEqual(newlyCleared(after, after), [])
})

test('as Black, the first doors show before any are opened', async () => {
  const dungeon = new Dungeon(memoryStorage(), 'b', async () => ({ e2e4: 0.6, d2d4: 0.35, g2g4: 0.05 }))
  assert.deepEqual((await dungeon.plan()).rooms.map(r => [r.key, r.state]), [[after(['e2e4']), 'dark'], [after(['d2d4']), 'dark']])
  assert.equal(await dungeon.clearance(), 0)
})

test('a level is surveyed once, even if the page is closed', async () => {
  const storage = memoryStorage()
  let asked = 0
  const counting = (...args) => { asked++; return replies(...args) }
  const dungeon = dungeonOf(storage, counting)
  for (const { line } of await lines(dungeon.level)) await dungeon.won(history([...line, 'g7g6']))
  const plan = await dungeon.plan()
  const before = asked
  assert.deepEqual(await dungeonOf(storage, counting).plan(), plan)
  assert.equal(asked, before)
})
