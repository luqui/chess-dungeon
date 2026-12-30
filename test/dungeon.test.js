import test from 'node:test'
import assert from 'node:assert/strict'
import { Dungeon } from '../dungeon.js'
import { Quest } from '../quest.js'
import { levelInfo, opponentAt } from '../levels.js'
import { randomFrom } from '../chance.js'
import { START, boardAt, historyOf, turnOf } from '../book.js'
import { readFileSync } from 'node:fs'
import { memoryStorage, seeded } from './fixture.js'

const after = line => line.length && historyOf(line).at(-1).key
// White always answers alike, and Black has the same few replies everywhere.
const ANSWERS = ['e2e4', 'd2d3', 'a2a3', 'h2h3', 'c2c3', 'b2b3', 'f2f3', 'g2g3', 'a3a4', 'h3h4']
const REPLIES = { a7a6: 0.5, b7b6: 0.3, c7c6: 0.15, d7d6: 0.05 }
const replies = async (rating, line) => {
  const legal = boardAt(line.length ? after(line) : START).moves({ verbose: true }).map(m => m.lan)
  const left = Object.entries(REPLIES).filter(([uci]) => legal.includes(uci))
  const total = left.reduce((sum, [, p]) => sum + p, 0)
  return Object.fromEntries(left.map(([uci, p]) => [uci, p / total]))
}
const clearedIn = dungeon => Object.keys(dungeon.side.rooms).filter(key => dungeon.isCleared(key)).sort()
const dungeonOf = (storage = memoryStorage(), predict = replies) => new Dungeon(new Quest(storage), 'w', predict)

// Every line that an opponent leads to.
async function lines(foe, line = [ANSWERS[0]], reach = 1) {
  const open = Object.entries(await replies(foe.rating, line)).filter(([, p]) => p * reach >= foe.cutoff)
  if (!open.length) return [{ line }]
  const deeper = open.map(([uci, p]) => lines(foe, [...line, uci, ANSWERS[(line.length + 1) / 2]], reach * p))
  return (await Promise.all(deeper)).flat()
}

// Whether a room had an elo, when rooms did.
const holdsElo = key => randomFrom(`elo ${key}`)() < 0.5
const storageAt = level => memoryStorage({ 'openings-dungeon': JSON.stringify({ level }) })
const roomsOn = line => historyOf(line).filter(h => turnOf(h.key) === 'w').map(h => h.key)
// The elos of the moves of one colour on a line, when each of them merits as many.
const elosOn = (line, merit = 1, color = 'w') => historyOf(line).filter(h => turnOf(h.from) === color)
  .flatMap(({ from }) => Array.from({ length: merit }, (_, i) => `${from} #${i + 1}`))
// Earns by a move of some merit from a place, with no multiplier. Returns how many elos are new.
function earn(dungeon, way, merit) {
  dungeon.appraise(way.at(-1)?.key ?? START, { merits: { move1: 1, move2: 2, move3: 3 } })
  dungeon.quest.state.points = 0
  return dungeon.earn(way, `move${merit}`).count
}
// Plays a line with moves of some merit, which ends on safe ground. Returns how much was regained.
function travel(dungeon, line, merit = 1) {
  const way = historyOf(line)
  way.forEach(({ from }, i) => { if (turnOf(from) === dungeon.color) earn(dungeon, way.slice(0, i), merit) })
  return clearWay(dungeon, way)
}
// Clears every place on a way. Returns how much was regained.
const clearWay = (dungeon, way) => way.reduce((sum, _, i) => sum + dungeon.clear(way.slice(0, i + 1)), 0)

test('bringing home enough loot opens the next level', async () => {
  const storage = memoryStorage()
  const open = () => new Dungeon(new Quest(storage, { goal: 5 }), 'w', replies)
  const dungeon = open()
  const all = await lines(dungeon.quest.opponent)
  const loot = new Set()
  let level = 1
  for (const { line } of all.slice(0, 8)) {
    travel(dungeon, line)
    assert.equal(dungeon.quest.level.number, level, 'nothing opens on the way')
    const { rose } = dungeon.quest.goHome()
    elosOn(line).forEach(elo => loot.add(elo))
    if (rose) level++
    travel(dungeon, line)
    assert.equal(dungeon.quest.carried, 0, 'a level does not put loot back')
    dungeon.quest.endTrip()
    assert.deepEqual([dungeon.quest.level.number, dungeon.quest.progress], [level, { home: loot.size - 5 * (level - 1), carried: 0, goal: 5 }], 'what is left over counts')
  }
  assert.equal(level, 1 + Math.floor(loot.size / 5))
  assert.ok(level > 1)
  assert.deepEqual([open().quest.level, open().quest.progress], [dungeon.quest.level, dungeon.quest.progress])
})

test('moves pay up to a portal, and on other ways', async () => {
  const dungeon = dungeonOf()
  const { line } = (await lines(dungeon.quest.opponent)).find(l => l.line.length >= 7)
  const pays = plies => dungeon.pays(historyOf(line.slice(0, plies)))
  assert.deepEqual([0, 2, 4, 6].map(pays), [true, true, true, true])
  dungeon.clear(historyOf(line.slice(0, 4)), true)
  assert.deepEqual([0, 2, 4, 6].map(pays), [true, true, false, false])
  dungeon.clear(historyOf(line))
  assert.deepEqual(roomsOn(line.slice(0, 7)).map(key => dungeon.hasPortal(key)), [false, true, false], 'what is beyond is cleared all the same')
  assert.ok(dungeon.pays(historyOf([...line.slice(0, 2), 'g1f3', 'g8f6'])))
})

test('a position pays for the best move found there, wherever its elos are', async () => {
  const [home, purse, grave] = [d => d.quest.goHome(), () => {}, (d, way) => d.die(way)]
  for (const leave of [home, purse, grave]) {
    const random = seeded(7919)
    for (let i = 0; i < 40; i++) {
      const dungeon = dungeonOf()
      const { quest } = dungeon
      let most = 0
      for (let visit = 0; visit < 4; visit++) {
        const merit = Math.floor(random() * 4)
        assert.equal(earn(dungeon, [], merit), Math.max(0, merit - most), `${merit} after ${most}`)
        most = Math.max(most, merit)
        const { hoard, purse, graves } = quest.state
        const all = [...hoard, ...purse, ...graves.flatMap(g => g.elos)]
        assert.deepEqual(all.toSorted(), elosOn(['e2e4'], most))
        dungeon.enter(historyOf(['e2e4']))
        await leave(dungeon, historyOf(['e2e4', 'e7e5']))
      }
    }
  }
})

test('the rating of the trainee rises by each elo brought home, and meets that of each new opponent', async () => {
  const quest = new Quest(memoryStorage())
  const dungeon = new Dungeon(quest, 'w', replies)
  assert.deepEqual([quest.goal, quest.rating], [100, quest.level.rating])
  const home = () => quest.state.hoard.length
  const random = seeded(31)
  for (let trip = 0; trip < 60; trip++) {
    const line = []
    for (let ply = 0; ply < 12; ply++) {
      const moves = boardAt(line.length ? after(line) : START).moves({ verbose: true })
      if (moves.length) line.push(moves[Math.floor(random() * moves.length)].lan)
    }
    travel(dungeon, line)
    assert.equal(quest.rating, levelInfo(1).rating + home(), 'not before it is home')
    const { rose } = quest.goHome()
    assert.equal(quest.rating, levelInfo(1).rating + home())
    if (rose) assert.ok(quest.rating >= quest.level.rating && quest.rating < quest.level.rating + 100)
  }
  assert.ok(quest.level.number > 2, 'some levels opened')
})

test('a move pays its merit times the multiplier before it, which rises by what is new', async () => {
  const random = seeded(7919)
  const storage = memoryStorage()
  const places = ['e2e4', 'd2d4', 'c2c4', 'g1f3', 'b1c3'].flatMap(first => ['a7a6', 'b7b6', 'c7c6', 'd7d6'].map(reply => historyOf([first, reply])))
  let [points, expected, peak] = [0, 0, 0]
  const found = new Map()
  for (let i = 0; i < 200; i++) {
    const dungeon = dungeonOf(storage)
    const { quest } = dungeon
    assert.equal(quest.points, points, 'also after leaving the page')
    if (random() < 0.15) {
      const before = quest.multiplier
      assert.equal(quest.stumble(), before > 1)
      points = quest.points
      assert.equal(quest.multiplier, Math.max(1, before - 2))
    }
    const way = places[Math.floor(random() * places.length)]
    const merit = Math.floor(random() * 4)
    const { key } = way.at(-1)
    const fresh = Math.max(0, merit - (found.get(key) ?? 0))
    found.set(key, Math.max(merit, found.get(key) ?? 0))
    const times = 1 + Math.floor(points / 4)
    dungeon.appraise(key, { merits: { move1: 1, move2: 2, move3: 3 } })
    assert.equal(dungeon.earn(way, `move${merit}`).count, fresh * times)
    expected += fresh * times
    points = Math.min(28, points + fresh)
    peak = Math.max(peak, points)
    assert.deepEqual([quest.carried, new Set(quest.purse).size, quest.points], [expected, expected, points], 'each elo has its own name')
  }
  assert.ok(peak > 8, `${peak}`)
})

test('the multiplier starts again after each trip, however it ends', async () => {
  for (const end of [dungeon => dungeon.quest.goHome(), dungeon => dungeon.die(historyOf(['e2e4', 'a7a6']))]) {
    const storage = memoryStorage()
    const dungeon = dungeonOf(storage)
    dungeon.clear(historyOf(['e2e4', 'a7a6']))
    dungeon.quest.state.points = 9
    await end(dungeon)
    assert.deepEqual([dungeon.quest.multiplier, dungeonOf(storage).quest.points], [1, 0])
  }
})

test('a haul can open several levels at once', () => {
  const quest = new Quest(memoryStorage(), { goal: 5 })
  quest.setOut('w')
  quest.state.points = 28
  quest.earn(START, 2)
  assert.equal(quest.goHome().rose, true)
  assert.deepEqual([quest.level.number, quest.progress.home], [4, 1])
})

test('the trainee can be put on any level, even on a trip, and loses nothing by it', async () => {
  const storage = memoryStorage()
  const dungeon = dungeonOf(storage)
  const { quest } = dungeon
  quest.setOut('w')
  quest.earn(START, 3)
  quest.goHome()
  dungeon.saveJourney({ line: ['e2e4', 'a7a6'] })
  quest.earn(after(['e2e4', 'a7a6']), 2)
  const kept = ({ level, sides, ...state }) => ({ ...state, sides: Object.values(sides).map(({ replies, repliesFor, merits, best, gradedFor, ...side }) => side) })
  const before = structuredClone(kept(quest.state))
  for (const number of [7, 1, 12, 3]) {
    dungeon.appraise(START, { merits: { e2e4: 1 }, best: ['e2e4'] })
    await dungeon.style(historyOf(['e2e4']))
    quest.putOn(number)
    const now = dungeonOf(storage)
    assert.deepEqual(now.quest.level, levelInfo(number))
    assert.equal(now.quest.rating, levelInfo(1).rating + (number - 1) * now.quest.goal + 3)
    assert.deepEqual(kept(now.quest.state), before)
    assert.equal(now.isGraded(START), false, 'that was for another strength')
  }
})

test('progress from when rooms held loot keeps its level, its rating and its piles', () => {
  const { positions } = JSON.parse(readFileSync(new URL('../book.json', import.meta.url)))
  const keys = Object.keys(positions).filter(key => key !== START && turnOf(key) === 'w')
  const halved = { home: (count, spent) => Math.floor((count - spent) / 2), best: 15 }
  const kept = { home: (count, spent) => keys.slice(0, count).filter(holdsElo).length - spent, best: 31 }
  for (const [currency, now] of [[undefined, halved], ['elos', kept]]) {
    for (const [count, spent] of [[0, 0], [7, 0], [199, 0], [333, 100], [599, 200]]) {
      const [home, dropped, carried] = [[0, count], [count, count + 12], [count + 12, count + 30]].map(([from, to]) => keys.slice(from, to))
      const rooms = Object.fromEntries([...home, ...dropped, ...carried].map(key => [key, { cleared: home.includes(key), moves: [], barren: key === carried[0] }]))
      const graves = dropped.map(key => ({ color: 'w', line: ['e2e4'], rooms: [key] }))
      const saved = { currency, level: 1 + spent / 100, spent, best: 31, away: 'w', trip: carried, journey: { line: ['e2e4'] }, hearts: 2, graves, sides: { w: { rooms, fallen: [], replies: {} }, b: { rooms: {}, fallen: [], replies: {} } } }
      const storage = memoryStorage({ 'openings-dungeon': JSON.stringify(saved) })
      const quest = new Quest(storage)
      assert.deepEqual([quest.level.number, quest.progress.home, quest.best, quest.hearts], [saved.level, now.home(count, spent), now.best, 2])
      assert.deepEqual(quest.state.graves.map(g => g.elos), dropped.filter(holdsElo).map(key => [key]), 'no empty graves')
      assert.deepEqual(quest.state.purse, carried.slice(1).filter(holdsElo))
      assert.equal(quest.earn(keys[0], 3), 3, 'moves in rooms of then can earn all of theirs')
      assert.deepEqual(new Quest(storage).state, quest.state, 'only once')
    }
  }
})

test('levels never run out', () => {
  const levels = [1, 5, 9, 10, 30].map(levelInfo)
  assert.ok(levels.every(l => l.name))
  assert.ok(levels.every((l, i) => !i || l.rating > levels[i - 1].rating))
  const foes = levels.map(l => opponentAt(l.rating))
  assert.ok(foes.every((foe, i) => foe.cutoff > 0 && (!i || foe.cutoff < foes[i - 1].cutoff)))
})

// Two lines that only have the first move in common.
async function apart() {
  const [{ line: first }, ...others] = await lines(opponentAt(levelInfo(1).rating))
  return [first, others.find(({ line }) => !roomsOn(line).some(key => roomsOn(first).includes(key))).line]
}

test('a lost trip takes its rooms with it, but not those brought home before', async () => {
  const dungeon = dungeonOf()
  const { quest } = dungeon
  const [first, second] = await apart()
  travel(dungeon, first)
  assert.deepEqual([quest.state.purse, quest.state.hoard], [elosOn(first), []])
  assert.equal(quest.goHome().banked, elosOn(first).length)
  assert.deepEqual([quest.state.purse, quest.state.hoard], [[], elosOn(first)])
  const before = clearedIn(dungeon)
  dungeon.saveJourney({ line: second })
  travel(dungeon, first.slice(0, 3))
  travel(dungeon, second)
  assert.equal((await dungeon.die(historyOf(second))).lost, elosOn(second).length - 1, 'the first move was paid for')
  assert.deepEqual([clearedIn(dungeon), quest.carried, dungeon.journey], [before, 0, null])
  assert.ok(dungeon.side.rooms[roomsOn(second)[0]], 'the trainee still remembers them')
})

test('a room offers the moves that would earn more than was earned there, wherever the elos are now', async () => {
  const [line] = await apart()
  const [here, key] = [historyOf(line.slice(0, 2)), after(line.slice(0, 2))]
  const merits = { bad: 0, good: 1, best: 2, brilliant: 3 }
  const above = least => Object.fromEntries(Object.entries(merits).filter(([, merit]) => merit > least))
  const dungeon = dungeonOf()
  assert.deepEqual(dungeon.offers(here), {}, 'nobody knows yet')
  dungeon.appraise(key, { merits, best: ['best'] })
  dungeon.appraise(key, { merits: { bad: 3 }, best: ['bad'] })
  for (const [i, uci] of Object.keys(merits).entries()) {
    assert.deepEqual(dungeon.earn(here, uci), { merit: i, isBest: uci === 'best', times: 1, count: Math.min(i, 1) })
    assert.deepEqual(dungeon.offers(here), above(i), 'the first grades stay')
  }
  dungeon.clear(here)
  await dungeon.die(here)
  assert.deepEqual(dungeon.offers(here), {}, 'dropped elos are not earned again')
  const { quest, white } = gatesOf(memoryStorage(), 1)
  travel(white, line)
  assert.ok(quest.goHome().rose)
  assert.equal(white.merits(key).move1, 1, 'they show until someone comes back')
})

test('grades and replies are kept, but not those from before the rules for them changed', async () => {
  const storage = memoryStorage()
  dungeonOf(storage).appraise(START, { merits: { e2e4: 2 }, best: ['e2e4'] })
  dungeonOf(storage).earn([], 'e2e4')
  dungeonOf(storage).clear(historyOf(['e2e4', 'a7a6']))
  const again = dungeonOf(storage)
  await again.style(historyOf(['e2e4']))
  again.quest.save()
  assert.deepEqual([again.merits(START), again.isBest(START, 'e2e4')], [{ e2e4: 2 }, true])
  assert.ok(Object.keys(again.side.replies).length)
  const { rules, ...older } = again.quest.state
  const dungeon = dungeonOf(memoryStorage({ 'openings-dungeon': JSON.stringify(older) }))
  assert.deepEqual([dungeon.merits(START), dungeon.quest.state.purse], [null, elosOn(['e2e4'], 2)], 'what was earned stays')
  assert.deepEqual([dungeon.side.replies, dungeon.isBest(START, 'e2e4')], [{}, false])
})

test('loot lost by dying waits at the place of death until the trainee gets there', async () => {
  const [first, second] = await apart()
  const lose = async () => {
    const dungeon = dungeonOf()
    travel(dungeon, first)
    await dungeon.die(historyOf(first))
    return dungeon
  }
  const [count, more] = [elosOn(first).length, elosOn(second).length - 1]

  const back = await lose()
  assert.deepEqual([back.quest.state.hoard, back.quest.carried, back.graves], [[], 0, [{ line: first, loot: elosOn(first), count }]])
  assert.deepEqual([...back.waysToGraves.keys()], historyOf(first).map(h => h.key))
  assert.equal(travel(back, second), 0, 'elsewhere there is nothing')
  assert.equal(travel(back, first), count)
  assert.deepEqual([back.graves, back.quest.carried], [[], count + more], 'they are at stake again')
  assert.equal(travel(back, first), 0, 'only once')

  const again = await lose()
  assert.deepEqual(await again.die(historyOf(second.slice(0, 2))), { lost: 0, elos: [], isGone: false })
  assert.deepEqual(again.graves.map(g => g.count), [count], 'whoever dies with nothing leaves nothing, and takes nothing away')
  travel(again, second)
  await again.die(historyOf(second))
  assert.deepEqual(again.graves.map(g => g.count), [count, more], 'there can be many')
  assert.deepEqual(new Set(again.waysToGraves.keys()), new Set([...historyOf(first), ...historyOf(second)].map(h => h.key)))

  const home = await lose()
  travel(home, second.slice(0, 3))
  home.quest.goHome()
  assert.equal(home.graves[0].count, count, 'they wait for as long as it takes')
})

test('loot is in one place at a time, and what was dropped is only picked up where it lies, all at once', async () => {
  const all = (await lines(opponentAt(levelInfo(3).rating))).map(({ line }) => line)
  const seen = { picked: 0, passed: 0, most: 0 }
  for (let seed = 1; seed <= 12; seed++) {
    const random = seeded(seed * 7919)
    const dungeon = dungeonOf(storageAt(3))
    const { quest } = dungeon
    const found = new Set()
    // What was cleared on the trips that dropped loot at the ends of some lines.
    const cleared = new Map()
    const everywhere = () => [...quest.state.purse, ...quest.state.hoard, ...dungeon.graves.flatMap(g => g.loot)]
    for (let trip = 0; trip < 25; trip++) {
      // The trainee often goes back for what they dropped.
      const [grave] = dungeon.graves
      const line = grave && random() < 0.6 ? all.find(l => grave.line.every((uci, i) => l[i] === uci)) : all[Math.floor(random() * all.length)]
      const depth = 1 + Math.floor(random() * line.length / 2)
      const context = `seed ${seed}, trip ${trip}`
      for (let i = 1; i <= depth; i++) {
        const [graves, carried, home] = [dungeon.graves, [...quest.state.purse], [...quest.state.hoard]]
        const place = historyOf(line.slice(0, 2 * i))
        const way = [START, ...place.map(h => h.key)]
        const [reached, others] = [true, false].map(is => graves.filter(g => way.includes(after(g.line)) === is))
        const merit = Math.floor(random() * 4)
        const deserved = elosOn(line.slice(0, 2 * i - 1), merit).slice((i - 1) * merit)
        const fresh = deserved.filter(elo => !found.has(elo))
        assert.equal(earn(dungeon, place.slice(0, 2 * i - 2), merit), fresh.length, context)
        // Unstable ground is not cleared by coming there. The last room is where they get out.
        const isStable = i === depth || random() < 0.5
        const safe = place.filter(h => dungeon.isCleared(h.key)).map(h => h.key)
        const regained = isStable ? dungeon.clear(place) : dungeon.reach(place)
        const taken = quest.state.purse.filter(key => !carried.includes(key))
        assert.deepEqual([...taken].sort(), [...fresh, ...reached.flatMap(g => g.loot)].sort(), `${context}: what the move earned, and the piles that were reached`)
        assert.equal(regained, reached.reduce((sum, g) => sum + g.count, 0), context)
        assert.deepEqual([dungeon.graves, quest.state.hoard], [others, home], `${context}: the rest stays where it is`)
        const nowSafe = place.filter(h => dungeon.isCleared(h.key)).map(h => h.key)
        const restored = place.map(h => h.key).filter(key => reached.some(g => cleared.get(g.line.join())?.has(key)))
        assert.deepEqual(new Set(nowSafe), new Set([...safe, ...restored, ...(isStable ? [place.at(-1).key] : [])]), `${context}: only the ground they stand on, and what was cleared before a death`)
        seen.picked += reached.length
        seen.passed += others.filter(g => g.loot.some(elo => deserved.includes(elo))).length
        seen.most = Math.max(seen.most, others.length)
        taken.forEach(key => found.add(key))
        assert.deepEqual(everywhere().sort(), [...found].sort(), `${context}: each in one place, and none is ever lost`)
      }
      const [carried, home, graves] = [quest.state.purse, [...quest.state.hoard], dungeon.graves]
      if (random() < 0.5) {
        if (carried.length) cleared.set(line.slice(0, 2 * depth).join(), new Set(quest.state.trip.filter(key => dungeon.isCleared(key))))
        assert.deepEqual(await dungeon.die(historyOf(line.slice(0, 2 * depth))), { lost: carried.length, elos: carried, isGone: false }, context)
        assert.deepEqual(dungeon.graves.slice(0, graves.length), graves, `${context}: older piles stay`)
        assert.deepEqual(dungeon.graves.slice(graves.length).map(g => g.loot), carried.length ? [carried] : [], `${context}: all that was carried is dropped`)
        assert.deepEqual(quest.state.hoard, home, context)
      } else {
        await quest.goHome()
        assert.deepEqual([...quest.state.hoard].sort(), [...home, ...carried].sort(), `${context}: all that was carried is home`)
      }
      assert.deepEqual(everywhere().sort(), [...found].sort(), `${context}: none is ever lost`)
    }
  }
  assert.ok(seen.picked > 20 && seen.passed > 20 && seen.most > 1, JSON.stringify(seen))
})

test('loot that was destroyed when that was the rule is forgotten, and the pile of then still lies there', () => {
  const line = [...blackLine, 'a7a6']
  const [barren, held, won] = roomsOn(line)
  const room = more => ({ cleared: false, moves: [], ...more })
  const rooms = { [barren]: room({ barren: true }), [held]: room(), [won]: room({ barren: true, portal: true }) }
  const saved = { currency: 'elos', level: 1, spent: 0, best: 0, away: null, trip: [], journey: null, grave: { color: 'w', line: line.slice(0, 4), rooms: [barren, held, won] }, sides: { w: { rooms, fallen: [], replies: {} }, b: { rooms: {}, fallen: [], replies: {} } } }
  const dungeon = dungeonOf(memoryStorage({ 'openings-dungeon': JSON.stringify(saved) }))
  assert.deepEqual(dungeon.graves.flatMap(g => g.loot), [held].filter(holdsElo))
  assert.deepEqual([0, 2, 4, 6].map(plies => dungeon.pays(historyOf(line.slice(0, plies)))), [true, true, true, false])
})

test('a run that brings home more elos than any before is a record', () => {
  const dungeon = dungeonOf()
  const records = [1, 3, 2].map((merit, i) => {
    travel(dungeon, [['e2e4', 'd2d4', 'c2c4'][i], 'a7a6', 'h2h3'], merit)
    const { banked, isRecord } = dungeon.quest.goHome()
    return [banked, isRecord]
  })
  assert.deepEqual(records, [[2, true], [5, true], [2, false]])
  assert.equal(dungeon.quest.best, 5)
})

test('progress from when rooms were cleared by winning is kept', async () => {
  const key = after(['e2e4', 'a7a6'])
  const rooms = { [key]: { won: true, end: false, moves: ['d2d3'] }, [START]: { won: false, end: false, moves: ['e2e4'] } }
  const old = { level: 3, goal: 0.8, fallen: [START], rooms, replies: { [key]: [] } }
  const dungeon = dungeonOf(memoryStorage({ 'openings-dungeon-w': JSON.stringify(old) }))
  assert.deepEqual([dungeon.quest.level.number, dungeon.isCleared(key), dungeon.isCleared(START), dungeon.quest.state.hoard], [3, true, false, [key].filter(holdsElo)])
  assert.equal(dungeon.quest.progress.home, 0, 'the level it had reached begins anew')
  assert.deepEqual(dungeon.side.replies, {})
})

// As Black, the trainee always answers alike too.
const blackLine = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5']
const blackRooms = line => historyOf(line).filter(h => turnOf(h.key) === 'b').map(h => h.key)
const gatesOf = (storage, goal) => {
  const quest = new Quest(storage, { goal })
  return { quest, white: new Dungeon(quest, 'w', replies), black: new Dungeon(quest, 'b', replies) }
}

test('both gates lead to one level and one hoard, but each has its own rooms', async () => {
  const storage = memoryStorage()
  const { quest, white, black } = gatesOf(storage, 4)
  travel(white, blackLine.slice(0, 4))
  assert.throws(() => black.clear(historyOf(blackLine)), 'nobody is on both sides at once')
  assert.throws(() => black.saveJourney({ line: blackLine }))
  assert.equal((await quest.goHome()).rose, false)
  assert.ok(blackLine.every((_, i) => !black.isCleared(after(blackLine.slice(0, i + 1)))), 'what is clear as White is not as Black')
  travel(black, blackLine)
  assert.equal((await quest.goHome()).rose, true, 'loot from both counts')
  assert.deepEqual([quest.level.number, quest.state.hoard.length, quest.best], [2, 4, 2])
  assert.deepEqual(gatesOf(storage, 4).quest.state, quest.state)
})

test('a trip and a grave belong to the gate they began at', async () => {
  const { quest, white, black } = gatesOf(memoryStorage())
  white.saveJourney({ line: ['e2e4'] })
  assert.deepEqual([quest.away, white.journey, black.journey], ['w', { line: ['e2e4'] }, null])
  travel(white, blackLine.slice(0, 4))
  await white.die(historyOf(blackLine.slice(0, 4)))
  assert.deepEqual([quest.away, white.graves[0].count, black.graves, black.waysToGraves.size], [null, 2, [], 0])
  assert.equal(travel(black, blackLine), 0)
  assert.deepEqual([white.graves[0].count, quest.carried], [2, 2], 'what lies on one side does not count on the other')
  assert.deepEqual((await black.die(historyOf(blackLine))).lost, 2)
  assert.deepEqual([white, black].map(d => d.graves.map(g => g.count)), [[2], [2]], 'the next death leaves it alone')
})

test('when each gate had its own dungeon, no loot is lost by joining them', async () => {
  const roomsOf = keys => Object.fromEntries(keys.map(key => [key, { cleared: true, moves: [] }]))
  const [w, b] = [historyOf(blackLine.slice(0, 4)).map(h => h.key), historyOf(blackLine).map(h => h.key)]
  const [mine, theirs] = [roomsOn(blackLine.slice(0, 4)), blackRooms(blackLine)]
  const open = (white, black) => gatesOf(memoryStorage({
    'openings-dungeon-w': JSON.stringify({ version: 2, ...white }), 'openings-dungeon-b': JSON.stringify({ version: 2, ...black }),
  }))
  const grave = keys => ({ line: ['e2e4'], rooms: keys })

  const home = open({ level: 3, spent: 1, best: 2, rooms: roomsOf(w) }, { level: 1, spent: 0, best: 3, rooms: roomsOf(b) })
  assert.deepEqual([home.quest.level.number, home.quest.best, home.quest.progress.home], [3, 1, Math.floor((mine.length + theirs.length - 1) / 2)])
  assert.deepEqual(home.quest.state.hoard.toSorted(), [...mine, ...theirs].filter(holdsElo).sort())

  const unpaid = open({ level: 3, rooms: roomsOf(w) }, { level: 1, rooms: roomsOf(b) })
  assert.equal(unpaid.quest.progress.home, Math.floor(theirs.length / 2), 'levels were not always paid for with loot')

  const away = open(
    { level: 1, rooms: roomsOf(w), trip: w, journey: { line: blackLine.slice(0, 4) }, grave: grave([after(['d2d4', 'd7d5'])]) },
    { level: 1, rooms: roomsOf(b), trip: b, journey: { line: blackLine } })
  assert.deepEqual([away.quest.away, away.quest.state.purse, away.quest.state.hoard], ['b', theirs.filter(holdsElo), mine.filter(holdsElo)], 'the other trip is home')
  assert.deepEqual([away.black.journey, away.white.graves.flatMap(g => g.loot)], [{ line: blackLine }, [after(['d2d4', 'd7d5'])].filter(holdsElo)])

  const one = gatesOf(memoryStorage({ 'openings-dungeon-b': JSON.stringify({ version: 2, level: 2, spent: 0, rooms: roomsOf(b) }) }))
  assert.deepEqual([one.quest.level.number, one.quest.state.hoard], [2, theirs.filter(holdsElo)])
  one.quest.forget()
  assert.deepEqual(gatesOf(one.quest.storage).quest.state, gatesOf(memoryStorage()).quest.state, 'forgetting is for good')
})

test('the opponent opens only the doors of the level, and those to rooms you have cleared a quarter as often', async () => {
  for (const number of [1, 3, 6]) {
    const random = seeded(number * 7919)
    let asked = []
    const dungeon = dungeonOf(storageAt(number), (rating, line) => { asked.push(line.length); return replies(rating, line) })
    const { cutoff, rating } = dungeon.quest.opponent
    const all = await lines(dungeon.quest.opponent)
    for (let i = 0; i < 12; i++) {
      const { line } = all[Math.floor(random() * all.length)]
      let reach = 1
      for (let n = 1; n < line.length; n += 2) {
        const before = line.slice(0, n)
        const odds = await replies(rating, before)
        const open = Object.entries(odds).filter(([, p]) => p * reach >= cutoff)
        const expected = open.map(([uci, p]) => [uci, p * (dungeon.isCleared(after([...before, uci])) ? 0.25 : 1)])
        asked = []
        const weights = await dungeon.style(historyOf(before))
        assert.deepEqual(weights.map(m => m.uci), expected.map(([uci]) => uci), `level ${number}, after ${before}`)
        weights.forEach(({ weight }, j) => assert.ok(Math.abs(weight - expected[j][1]) < 1e-3, `level ${number}, after ${before}`))
        assert.ok(asked.every(length => length <= n), 'it never looks beyond the doors')
        reach *= odds[line[n]]
      }
      dungeon.clear(historyOf(line.slice(0, 2 + 2 * Math.floor(random() * (line.length - 1) / 2))))
    }
  }
})

test('past the last door the opponent plays on like a person', async () => {
  const dungeon = dungeonOf()
  const [{ line }] = await lines(dungeon.quest.opponent)
  const expected = await replies(dungeon.quest.strength, line)
  assert.deepEqual(Object.fromEntries((await dungeon.style(historyOf(line))).map(m => [m.uci, m.weight])), expected)
})

test('progress from before refuted moves were remembered has none, and takes them', () => {
  const storage = memoryStorage()
  const before = dungeonOf(storage)
  for (const side of Object.values(before.quest.state.sides)) delete side.refuted
  before.quest.save()
  const dungeon = dungeonOf(storage)
  assert.deepEqual(dungeon.refuted(START), [])
  dungeon.refute(START, 'g2g4')
  assert.deepEqual(dungeonOf(storage).refuted(START), ['g2g4'])
})

test('forgetting returns to an untouched first level', async () => {
  const storage = memoryStorage()
  const dungeon = dungeonOf(storage)
  for (const { line } of await lines(dungeon.quest.opponent)) dungeon.clear(historyOf(line))
  await dungeon.quest.goHome()
  dungeon.saveJourney({ line: ['e2e4'] })
  dungeon.quest.forget()
  assert.deepEqual(dungeonOf(storage).quest.state, dungeonOf().quest.state)
})

test('the dungeon goes by the rating with all that is carried, and what is known is only for that strength', async () => {
  const asked = new Set()
  const storage = memoryStorage()
  const dungeon = dungeonOf(storage, (rating, line) => { asked.add(rating); return replies(rating, line) })
  const { quest } = dungeon
  const ask = async line => { asked.clear(); await dungeon.style(historyOf(line)); return [...asked] }
  dungeon.enter(historyOf(['e2e4', 'a7a6', 'd2d3']))
  dungeon.appraise(START, { merits: { e2e4: 2 } })
  let last = quest.opponent
  assert.deepEqual(await ask(['e2e4']), [levelInfo(1).rating])
  for (const carried of [5, 60, 260, 1100]) {
    quest.state.purse = Array.from({ length: carried }, (_, i) => `elo ${i}`)
    const { rating, cutoff } = quest.opponent
    assert.equal(rating, quest.strength)
    assert.ok(Math.abs(rating - (quest.rating + carried)) <= 50, `${rating} with ${carried}`)
    assert.equal(dungeon.isGraded(START), rating === levelInfo(1).rating)
    assert.deepEqual(await ask(['e2e4']), rating === last.rating ? [] : [rating])
    assert.deepEqual(await ask(['e2e4']), [], 'only once')
    assert.ok(rating === last.rating || cutoff < last.cutoff, 'stronger opponents know rarer lines')
    last = { rating, cutoff }
  }
  dungeon.appraise(START, { merits: { e2e4: 1 } })
  assert.deepEqual([dungeon.isGraded(START), dungeon.merits(START)], [true, { e2e4: 1 }])
  await dungeon.die(historyOf(['e2e4', 'a7a6']))
  assert.deepEqual([quest.strength, dungeon.isGraded(START)], [levelInfo(1).rating, false], 'who drops the elos is weaker again')
})

test('the opponent is surveyed once, even if the page is closed', async () => {
  const storage = memoryStorage()
  let asked = 0
  const counting = (...args) => { asked++; return replies(...args) }
  const dungeon = dungeonOf(storage, counting)
  const all = await lines(dungeon.quest.opponent)
  const survey = async dungeon => {
    const styles = []
    for (const { line } of all) styles.push(await dungeon.style(historyOf(line.slice(0, -2))))
    return styles
  }
  const styles = await survey(dungeon)
  dungeon.quest.save()
  const before = asked
  assert.ok(before > 0)
  assert.deepEqual(await survey(dungeonOf(storage, counting)), styles)
  assert.equal(asked, before)
})

const MATED = ['f2f3', 'e7e5', 'g2g4', 'd8h4']

test('checkmate destroys loot, which can then be earned anew', () => {
  const dungeon = dungeonOf()
  travel(dungeon, MATED.slice(0, 2))
  const { carried } = dungeon.quest
  assert.ok(carried)
  const { lost, isGone } = dungeon.die(historyOf(MATED))
  assert.deepEqual([lost, isGone, dungeon.graves, dungeon.quest.carried], [carried, true, [], 0])
  assert.equal(earn(dungeon, [], 1), 1)
})

test('loot that was left at a checkmate before is gone, and other loot is not', () => {
  const graveAt = line => ({ color: 'w', line, rooms: [], elos: elosOn(line) })
  const storage = memoryStorage()
  const { quest } = dungeonOf(storage)
  quest.state.graves = [graveAt(MATED), graveAt(MATED.slice(0, 2))]
  quest.save()
  assert.deepEqual(dungeonOf(storage).graves.map(({ line }) => line), [MATED.slice(0, 2)])
})
