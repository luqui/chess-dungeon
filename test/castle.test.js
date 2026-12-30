import test from 'node:test'
import assert from 'node:assert/strict'
import { START, boardAt, historyOf, turnOf } from '../book.js'
import { Castle } from '../castle.js'
import { Dungeon } from '../dungeon.js'
import { Expedition } from '../expedition.js'
import { Explorer } from '../explorer.js'
import { goodOptions } from '../judgement.js'
import { BRILLIANT, GOOD, GREAT } from '../merit.js'
import { Quest } from '../quest.js'
import { explored, gemsOf } from '../warren.js'
import { at, makeBook, memoryStorage, seeded } from './fixture.js'
import { book, walker } from './walker.js'

const uciOf = ({ uci }) => uci
const sorted = list => [...list].sort()

test('a hall of the trainee has a door for each good move, and only those that they found are open', () => {
  for (const color of ['w', 'b']) for (let seed = 1; seed <= 6; seed++) {
    const { castle, explorer, dungeon, lines } = walker(seed, 12, { color, wander: 0.2 })
    for (const line of lines) for (let ply = 0; ply <= line.length; ply++) {
      const key = at(...line.slice(0, ply))
      const doors = castle.doors(line.slice(0, ply))
      const played = Object.keys(explorer.edges(color)[key] ?? {})
      assert.deepEqual(sorted(doors.filter(d => d.isOpen).map(uciOf)), sorted(played))
      for (const door of doors) assert.equal(door.isHidden, turnOf(key) === color && !door.isOpen, 'only what the trainee is to find is hidden')
      for (const door of doors) assert.equal(door.isCleared, door.isOpen && dungeon.isCleared(door.key))
      if (turnOf(key) !== color || !book.has(key)) continue
      const good = goodOptions(book, key, 150).map(uciOf)
      assert.deepEqual(sorted(doors.map(uciOf)), sorted(new Set([...good, ...played])))
    }
  }
})

// The first lines in the book, shortest first, to different places that fit and have moves in it.
function linesOf(fits, count) {
  const seen = new Set()
  const lines = [[]]
  for (const line of lines) {
    if (lines.length > 4 * count) break
    for (const { uci } of book.theory(at(...line))) {
      const key = at(...line, uci)
      if (seen.has(key) || !book.theory(key).length) continue
      seen.add(key)
      lines.push([...line, uci])
    }
  }
  return lines.filter(fits).slice(0, count)
}

test('a graded hall outside the book always has a door on: those of moves that merit something, or else a few of the best', () => {
  const none = makeBook({})
  const legal = boardAt(START).moves({ verbose: true }).map(m => m.lan)
  const random = seeded(7919)
  for (let round = 0; round < 200; round++) {
    const dungeon = new Dungeon(new Quest(memoryStorage()), 'w', async () => ({}))
    const castle = new Castle({ book: none, dungeon, explorer: new Explorer(memoryStorage(), none), advantage: 150 })
    assert.deepEqual(castle.doors([]), [], 'nothing is known before it is graded')
    const from = Math.floor(random() * legal.length)
    const best = [...legal.slice(from), ...legal.slice(0, from)].slice(0, 1 + Math.floor(random() * 12))
    const paying = round % 2 ? best.slice(0, 1 + Math.floor(random() * best.length)) : []
    dungeon.appraise(START, { merits: Object.fromEntries(paying.map(uci => [uci, GOOD])), best })
    const doors = castle.doors([])
    assert.deepEqual(sorted(doors.map(uciOf)), sorted(paying.length ? paying.slice(0, 7) : best.slice(0, 3)))
    for (const { isHidden, loot } of doors) assert.deepEqual([isHidden, loot], [true, paying.length ? GOOD : 0])
  }
})

test('doors keep their order whatever the trainee learns, and it does not tell which moves are better', () => {
  const [novice, expert] = [walker(3, 1).castle, walker(3, 60).castle]
  let first = 0
  const halls = linesOf(line => turnOf(at(...line)) === 'w' && goodOptions(book, at(...line), 150).length, 800)
  for (const line of halls) {
    const [few, many] = [novice, expert].map(castle => castle.doors(line).map(uciOf))
    assert.deepEqual(many.filter(uci => few.includes(uci)), few.filter(uci => many.includes(uci)))
    const best = goodOptions(book, at(...line), 150).reduce((a, b) => (b.cp > a.cp ? b : a)).uci
    first += (few.indexOf(best) + 0.5) / few.length
  }
  assert.ok(Math.abs(first / halls.length - 0.5) < 0.04, `the best move is at ${first / halls.length}`)
})

test('a door that a hall gets later comes after all that it had, whatever the reason, and those keep their order', () => {
  const none = makeBook({})
  const legal = boardAt(START).moves({ verbose: true }).map(m => m.lan)
  let added = 0
  for (let seed = 1; seed <= 60; seed++) {
    const random = seeded(seed * 7919)
    const pick = () => legal[Math.floor(random() * legal.length)]
    const some = () => Array.from({ length: 1 + Math.floor(random() * 6) }, pick)
    const storage = memoryStorage()
    const color = 'wb'[seed % 2]
    let guessed = []
    const events = {
      play: ({ explorer }) => explorer.record(color, historyOf([pick()])),
      refute: ({ dungeon }) => dungeon.refute(START, pick()),
      grade: ({ dungeon }) => dungeon.appraise(START, { merits: Object.fromEntries(some().map(uci => [uci, GOOD])) }, random()),
      guess: () => { guessed = some() },
    }
    const seen = []
    for (let i = 0; i < 25; i++) {
      // It is all saved.
      const [dungeon, explorer] = [new Dungeon(new Quest(storage), color, async () => ({})), new Explorer(storage, none)]
      const names = Object.keys(events)
      const name = names[Math.floor(random() * names.length)]
      events[name]({ dungeon, explorer })
      const castle = new Castle({ book: none, dungeon, explorer, advantage: 150, guess: () => guessed })
      const doors = castle.furnish([], random() < 0.3 ? [pick()] : [])
      const ucis = doors.map(uciOf)
      const context = `seed ${seed}, ${name} ${i}`
      assert.deepEqual(ucis.filter(uci => seen.includes(uci)), seen.filter(uci => ucis.includes(uci)), context)
      const fresh = ucis.filter(uci => !seen.includes(uci))
      assert.deepEqual(ucis.slice(ucis.length - fresh.length), fresh, context)
      if (seen.length) for (const door of doors) if (fresh.includes(door.uci)) assert.equal(door.isAddition, true, context)
      if (seen.length) added += fresh.length
      seen.push(...fresh)
    }
  }
  assert.ok(added > 200)
})

test('a door tells what its move would be paid for, and that of a reply has no loot, whatever is in the room behind it', () => {
  const { castle, dungeon, explorer } = walker(1, 0)
  const line = ['e2e4', 'e7e5', 'g1f3', 'b8c6']
  const history = historyOf(line)
  explorer.record('w', history)
  dungeon.clear(history)
  const doorAt = (plies, uci) => castle.doors(line.slice(0, plies)).find(d => d.uci === uci)
  dungeon.appraise(at(...line), { merits: { f1b5: GOOD, d2d4: GREAT, h2h3: BRILLIANT } })
  const loot = () => [['f1b5', 4], ['d2d4', 4], ['h2h3', 4], ['b8c6', 3], ['g1f3', 2]].map(([uci, plies]) => doorAt(plies, uci).loot)
  assert.equal(doorAt(4, 'h2h3').isOpen, false, 'a good move outside the book has a door')
  assert.deepEqual(loot(), [GOOD, GREAT, BRILLIANT, 0, 0], 'a move is not paid for what comes after it')
  assert.deepEqual(gemsOf(explored(castle)), [at(...line)], 'from afar, the hall with the brilliant move is marked')
  dungeon.earn(history, 'd2d4')
  assert.deepEqual(loot(), [0, 0, BRILLIANT, 0, 0])
  dungeon.earn(history, 'h2h3')
  assert.deepEqual(loot(), [0, 0, 0, 0, 0])
  assert.deepEqual(gemsOf(explored(castle)), [])
})

test('a door is lit exactly if its move pays, by as much as it does, whatever happened before', async () => {
  const legal = key => boardAt(key).moves({ verbose: true }).map(m => m.lan)
  const few = key => legal(key).slice(0, 3)
  const none = makeBook({})
  const seen = { lit: 0, dark: 0, barred: 0 }
  for (let seed = 1; seed <= 12; seed++) {
    const random = seeded(seed * 7919)
    const pick = list => list[Math.floor(random() * list.length)]
    const color = 'wb'[seed % 2]
    const storage = memoryStorage()
    // It never gives the same answer twice.
    const judge = async key => ({ best: 0, cp: pick([0, 0, 0, -250]), bestUci: legal(key)[0] })
    const analyst = {
      judge, confirm: judge, best: async () => 300 * (random() < 0.25), slips: async () => 0, isStable: async () => true, hint: async () => null,
      lines: async key => [{ uci: legal(key)[0], cp: 0 }],
      grades: async line => ({ merits: Object.fromEntries(legal(at(...line)).map(uci => [uci, pick([0, 1, 2, 3])]).filter(([, merit]) => merit)) }),
    }
    for (let n = 0; n < 8; n++) {
      const [dungeon, explorer] = [new Dungeon(new Quest(storage), color, async () => ({})), new Explorer(storage, none)]
      const opponent = async history => pick(few(history.at(-1)?.key ?? START))
      const trip = new Expedition({ analyst, dungeon, color, opponent, advantage: 200, random, onEnter: (history, start) => explorer.record(color, history, { start }) })
      for (let i = 0; i < 24 && !trip.outcome; i++) {
        await new Promise(setImmediate)
        if (trip.paused) await trip.goBack()
        else if (trip.recovery?.isSunk) trip.step(-1)
        else if (trip.free && random() < 0.35) await trip.back()
        else if (!trip.myTurn) await trip.reply()
        else if (trip.recovery) await trip.play(pick(few(trip.key)))
        else {
          const { key } = trip
          const uci = pick(few(key))
          const { quest } = dungeon
          const [merits, isPaying, before] = [dungeon.merits(key), dungeon.pays(trip.history), quest.unearned(key, BRILLIANT).length]
          const { loot } = new Castle({ book: none, dungeon, explorer, advantage: 200 }).doors(trip.history.map(h => h.uci), [uci]).find(d => d.uci === uci)
          const result = await trip.play(uci)
          if (isPaying && !merits) continue
          const earned = trip.earned ?? { merit: 0, times: 1, count: 0 }
          const context = `seed ${seed}, trip ${n}, move ${i}`
          assert.deepEqual([earned.merit, earned.count > 0], [loot, loot > 0], context)
          assert.equal(earned.count, (before - quest.unearned(key, BRILLIANT).length) * earned.times, context)
          if (isPaying && merits[uci]) assert.equal(result, 'good', `${context}: what was graded as good is no mistake`)
          seen[!isPaying ? 'barred' : loot ? 'lit' : 'dark']++
        }
      }
      if (!trip.outcome) await dungeon.die(trip.soundHistory)
    }
  }
  assert.ok(seen.lit > 50 && seen.dark > 50 && seen.barred > 20, JSON.stringify(seen))
})

test('each refuted move has a door that is marked, and refuting changes nothing else', () => {
  const random = seeded(4242)
  for (const color of ['w', 'b']) {
    const { castle, dungeon, lines } = walker(5, 10, { color, wander: 0.2 })
    const mine = lines.flatMap(line => line.map((_, ply) => line.slice(0, ply))).filter(line => turnOf(at(...line)) === color)
    const before = new Map(mine.map(line => [line, castle.doors(line)]))
    for (const line of mine) {
      const moves = boardAt(at(...line)).moves({ verbose: true })
      dungeon.refute(at(...line), moves[Math.floor(random() * moves.length)].lan)
    }
    for (const line of mine) {
      const doors = castle.doors(line)
      assert.deepEqual(sorted(doors.filter(d => d.isRefuted).map(uciOf)), sorted(dungeon.refuted(at(...line))))
      const known = before.get(line)
      assert.deepEqual(doors.filter(d => known.some(({ uci }) => uci === d.uci)).map(d => ({ ...d, isRefuted: false, isHidden: !d.isOpen })), known)
      for (const door of doors) if (!known.some(({ uci }) => uci === door.uci)) assert.deepEqual([door.isRefuted, door.isOpen, door.isHidden, door.loot], [true, false, false, 0])
    }
  }
})

test('each door that leads to dropped loot tells how many elos lie that way in all, and no other does', async () => {
  const { castle: before, dungeon, explorer } = walker(5, 10)
  const line = ['e2e4', 'c7c5', 'g1f3', 'd7d6']
  const history = historyOf(line)
  explorer.record('w', history)
  dungeon.appraise(START, { merits: { e2e4: GREAT } })
  dungeon.earn([], 'e2e4')
  dungeon.reach(history)
  await dungeon.die(history)
  const castle = new before.constructor({ ...before, dungeon, explorer })
  const [{ count }] = dungeon.graves
  for (let ply = 0; ply <= line.length; ply++) {
    const expected = ply < line.length ? [[line[ply], count]] : []
    assert.deepEqual(castle.doors(line.slice(0, ply)).filter(d => d.dropped).map(d => [d.uci, d.dropped]), expected)
  }
  dungeon.appraise(at('e2e4', 'c7c5'), { merits: { d2d4: GREAT } })
  dungeon.earn(history.slice(0, 2), 'd2d4')
  await dungeon.die(history.slice(0, 2))
  const more = dungeon.graves[1].count
  const both = new before.constructor({ ...before, dungeon, explorer })
  assert.deepEqual([0, 1, 2, 3].map(ply => both.doors(line.slice(0, ply)).find(d => d.uci === line[ply]).dropped), [count + more, count + more, count, count])
  assert.ok(castle.doors([]).length > 1)
})
