import test from 'node:test'
import assert from 'node:assert/strict'
import { START, boardAt, historyOf } from '../book.js'
import { Castle } from '../castle.js'
import { Dungeon } from '../dungeon.js'
import { Expedition } from '../expedition.js'
import { Explorer } from '../explorer.js'
import { ascend, descend } from '../longwalk.js'
import { Quest } from '../quest.js'
import { at, makeBook, memoryStorage, seeded } from './fixture.js'

const none = makeBook({})
const lineOf = trip => trip.history.map(h => h.uci)

// Someone in the first hall, with loot dropped at the ends of some lines. The opponent would answer by `replies`, by
// the lines before them, and else by whatever they are asked to. `sharp` are the lines to danger.
async function seeker(drops, { color = 'w', replies = {}, sharp = [], bad = [] } = {}) {
  const [dungeon, explorer] = [new Dungeon(new Quest(memoryStorage()), color, async () => ({})), new Explorer(memoryStorage(), none)]
  for (const line of drops) {
    const history = historyOf(line)
    explorer.record(color, history)
    dungeon.reach(history)
    dungeon.appraise(at(...line.slice(0, -1)), { merits: { [line.at(-1)]: 1 } })
    dungeon.earn(history.slice(0, -1), line.at(-1))
    await dungeon.die(history)
  }
  const judge = async (key, uci) => ({ best: 0, cp: bad.includes(uci) ? -900 : 0 })
  const analyst = {
    judge, confirm: judge, best: async () => 0, isStable: async () => false, hint: async () => null, grades: async () => ({ merits: {} }),
    lines: async key => [{ uci: boardAt(key).moves({ verbose: true })[0].lan, cp: 0 }],
    slips: async line => (sharp.some(other => other.join() === line.join()) ? 0.3 : 0),
  }
  const opponent = async history => replies[history.map(h => h.uci).join(' ')] ?? boardAt(history.at(-1)?.key ?? START).moves({ verbose: true })[0].lan
  const trip = new Expedition({ analyst, dungeon, opponent, color, advantage: 200 })
  const castle = () => new Castle({ book: none, dungeon, explorer, advantage: 200 })
  const visited = []
  // They stop after so many halls, if they are told to.
  const pace = most => {
    visited.length = 0
    return { rest: async () => { visited.push(lineOf(trip)) }, isStopped: () => visited.length >= most }
  }
  const go = (uci, most = Infinity) => descend(trip, uci, { towardLoot: line => castle().towardLoot(line), ...pace(most) })
  const climb = (most = Infinity) => ascend(trip, pace(most))
  return { trip, dungeon, castle, go, climb, visited }
}

const LINE = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6']

test('who follows the arrow passes every hall on the way, and stops with the loot in hand', async () => {
  const { trip, dungeon, go, visited } = await seeker([LINE])
  await go(LINE[0])
  assert.deepEqual([lineOf(trip), dungeon.graves, trip.reclaimed], [LINE, [], 1])
  assert.deepEqual(visited, [1, 2, 3, 4, 5].map(ply => LINE.slice(0, ply)))
})

test('they stop at the nearest loot, though there is more below', async () => {
  const { trip, dungeon, go } = await seeker([LINE, LINE.slice(0, 2)])
  await go(LINE[0])
  assert.deepEqual([lineOf(trip), dungeon.graves.length], [LINE.slice(0, 2), 1])
})

test('an ambush on the way stops them where it leads', async () => {
  const ambush = [...LINE.slice(0, 3), 'd7d6']
  const { trip, go } = await seeker([LINE], { replies: { [LINE.slice(0, 3).join(' ')]: 'd7d6' }, sharp: [ambush] })
  await go(LINE[0])
  assert.deepEqual([lineOf(trip), trip.ambushes, trip.isInDanger], [ambush, 1, true])
})

test('a mistake on the way stops them', async () => {
  const { trip, go } = await seeker([LINE], { bad: ['g1f3'] })
  await go(LINE[0])
  assert.ok(trip.recovery)
  assert.deepEqual(trip.soundHistory.map(h => h.uci), LINE.slice(0, 2))
})

test('they never choose between two ways, nor take one that is boarded up or ends in checkmate', async () => {
  const mate = ['f2f3', 'e7e5', 'g2g4', 'd8h4']
  const { castle, dungeon } = await seeker([mate, LINE])
  assert.equal(castle().towardLoot([]), null, 'two doors are marked')
  assert.deepEqual([1, 2, 3].map(ply => castle().towardLoot(mate.slice(0, ply))), ['e7e5', 'g2g4', null])
  assert.equal(castle().towardLoot(['a2a3']), null)
  dungeon.refute(at('e2e4', 'e7e5'), 'g1f3')
  assert.equal(castle().towardLoot(LINE.slice(0, 2)), null)
})

test('wherever loot lies, they come to it or to the first hall with two ways', async () => {
  const seen = { loot: 0, fork: 0 }
  for (let seed = 1; seed <= 40; seed++) {
    const random = seeded(seed * 7919)
    const drops = Array.from({ length: 3 }, () => {
      const line = []
      const length = 2 * (1 + Math.floor(random() * 4)) + seed % 2
      while (line.length < length) line.push(boardAt(at(...line)).moves({ verbose: true })[Math.floor(random() * 2)].lan)
      return line
    })
    const color = 'wb'[seed % 2]
    const { trip, castle, go, dungeon } = await seeker(drops, { color })
    const before = dungeon.graves.length
    await go(drops[0][0])
    const marked = castle().doors(lineOf(trip)).filter(d => d.depthOfGrave)
    if (trip.reclaimed) assert.ok(dungeon.graves.length < before)
    else assert.ok(marked.length > 1, `seed ${seed}: ${lineOf(trip)}`)
    seen[trip.reclaimed ? 'loot' : 'fork']++
  }
  assert.ok(seen.loot > 5 && seen.fork > 5, JSON.stringify(seen))
})

test('who climbs passes every hall on the way to town', async () => {
  for (const [color, plies] of [['w', [5, 4, 3, 2, 1]], ['b', [4, 3, 2, 1, 0]]]) {
    const line = LINE.slice(0, plies[0] + 1)
    const { trip, go, climb, visited } = await seeker([line], { color })
    await go(line[0])
    const { hallsToTown } = trip
    await climb()
    assert.deepEqual(visited, plies.map(ply => line.slice(0, ply)))
    assert.equal(hallsToTown, visited.length + 1)
    assert.deepEqual([trip.outcome.result, trip.outcome.via], ['home', 'walk'])
  }
})

test('an ambush stops who climbs where it leads', async () => {
  const [place, ambush] = [LINE.slice(0, 3), [...LINE.slice(0, 3), 'd7d6']]
  const replies = {}
  const { trip, go, climb } = await seeker([LINE], { replies, sharp: [ambush] })
  await go(LINE[0])
  replies[place.join(' ')] = 'd7d6'
  await climb()
  assert.deepEqual([lineOf(trip), trip.ambushes, trip.isInDanger, trip.outcome], [ambush, 1, true, null])
})

test('who has an answer to danger climbs out of it', async () => {
  const { trip, climb } = await seeker([], { sharp: [LINE.slice(0, 2)] })
  await trip.walk(LINE[0])
  await trip.walk(LINE[1])
  await trip.walk(LINE[2])
  await climb()
  assert.equal(trip.outcome.result, 'home')
})

test('who is told to stop does so in the next hall, either way, and may go on from there', async () => {
  for (let halls = 1; halls < LINE.length; halls++) {
    const { trip, go, climb } = await seeker([LINE])
    await go(LINE[0], halls)
    assert.deepEqual(lineOf(trip), LINE.slice(0, halls))
    await go(LINE[halls])
    assert.deepEqual([lineOf(trip), trip.reclaimed], [LINE, 1])
    await climb(halls)
    assert.deepEqual([lineOf(trip), trip.outcome], [LINE.slice(0, -halls), null])
    await climb()
    assert.equal(trip.outcome.result, 'home')
  }
})
