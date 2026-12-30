import test from 'node:test'
import assert from 'node:assert/strict'
import { Analyst } from '../analyst.js'
import { Dungeon } from '../dungeon.js'
import { HEARTS, Quest } from '../quest.js'
import { Expedition } from '../expedition.js'
import { listenTo } from '../cues.js'
import { standing } from '../voice.js'
import { START, applyUci, boardAt, turnOf } from '../book.js'
import { Castle } from '../castle.js'
import { Explorer } from '../explorer.js'
import { chanceOf } from '../chance.js'
import { at, makeBook, memoryStorage, seeded } from './fixture.js'

// Everything is level and calm, but for the evals of `moves` and the `sharp` positions.
// In `winning` positions the trainee stands at +3. Every move merits 1, but for those in `merits`, and bad ones.
function scripted({ moves = {}, merits = {}, theory = [], sharp = [], winning = [], better = 'a2a3', hint = null, evals = {}, isCalm = true } = {}) {
  async function judge(key, uci) {
    const best = await this.best(key)
    return { cp: moves[uci] ?? best, best, bestUci: better, isTheory: theory.includes(uci) }
  }
  return {
    judge, confirm: judge,
    best: async key => evals[key] ?? (winning.includes(key) ? 300 : 0),
    lines: async key => [{ uci: boardAt(key).moves({ verbose: true })[0].lan, cp: 0 }],
    slips: async line => (sharp.includes(at(...line)) ? 0.3 : 0.01),
    isStable: async () => isCalm,
    hint: async () => hint,
    grades: async line => ({ merits: Object.fromEntries(boardAt(at(...line)).moves({ verbose: true }).map(({ lan }) => [lan, merits[lan] ?? (moves[lan] < 0 ? 0 : 1)])), best: [better] }),
  }
}
function start({ replies = [], color = 'w', storage = memoryStorage(), hearts, random, onMove, ahead, forgiving, ...script } = {}) {
  const dungeon = new Dungeon(new Quest(storage), color, async () => ({}))
  if (hearts) dungeon.quest.state.hearts = hearts
  const opponent = Array.isArray(replies) ? async () => replies.shift() : replies
  const trip = new Expedition({ analyst: scripted(script), dungeon, opponent, color, advantage: 200, ahead, forgiving, random, onMove })
  return { trip, dungeon, storage }
}
const turn = async (trip, uci) => { const result = await trip.play(uci); return result === 'good' ? trip.reply() : result }

// Climbs to the next room, through the hall of the opponent.
const climb = async trip => {
  const result = await trip.back()
  return result === 'back' && trip.theirTurn ? trip.back() : result
}

const legal = key => boardAt(key).moves({ verbose: true }).map(m => m.lan)

test('on stable ground the trainee may go back, and clears the rooms behind them', async () => {
  const { trip, dungeon } = start({ replies: ['e7e5', 'b8c6', 'b8c6', 'e7e5'] })
  await turn(trip, 'e2e4')
  assert.deepEqual([trip.free, dungeon.isCleared(at('e2e4', 'e7e5'))], [true, true])
  await turn(trip, 'g1f3')
  assert.equal(await climb(trip), 'back')
  assert.deepEqual([trip.key, trip.free], [at('e2e4', 'e7e5'), true])
  assert.equal(await climb(trip), 'over')
  assert.deepEqual([trip.outcome.result, trip.outcome.banked], ['home', 2])
})

test('moves earn what they merit, once', async () => {
  const { trip, dungeon } = start({ replies: ['e7e5', ...Array(5).fill('b8c6')], merits: { e2e4: 2, g1f3: 0, b1c3: 3 } })
  const { quest } = dungeon
  const play = async uci => { await turn(trip, uci); return [trip.earned, quest.carried] }
  assert.deepEqual(await play('e2e4'), [{ merit: 2, isBest: false, times: 1, count: 2 }, 2])
  assert.deepEqual(await play('g1f3'), [{ merit: 0, isBest: false, times: 1, count: 0 }, 2])
  await climb(trip)
  assert.deepEqual(await play('b1c3'), [{ merit: 3, isBest: false, times: 1, count: 3 }, 5], 'a better move in the same room')
  await climb(trip)
  assert.deepEqual(await play('b1c3'), [{ merit: 0, isBest: false, times: 2, count: 0 }, 5])
})

test('moves, ground and hints are judged for the rating with all that is carried', async () => {
  const storage = memoryStorage({ 'openings-dungeon': JSON.stringify({ level: 3, spent: 0, currency: 'elos', hoard: Array.from({ length: 40 }, (_, i) => `old ${i}`), points: 28 }) })
  const { trip } = start({ storage, replies: ['e7e5', 'b8c6'], merits: { e2e4: 3, g1f3: 3 }, moves: { g2g4: -250 }, ahead: 200 })
  const asked = { grades: [], slips: [], hint: [] }
  for (const [name, seen] of Object.entries(asked)) {
    const answer = trip.analyst[name]
    trip.analyst[name] = (line, given, rating) => { seen.push(name === 'grades' ? given : rating); return answer(line) }
  }
  await turn(trip, 'e2e4')
  await turn(trip, 'g1f3')
  await new Promise(setImmediate)
  await trip.play('g2g4')
  // Three elos, eight times over, are 24.
  assert.deepEqual(asked, { grades: [1100, 1200, 1200], slips: [1200, 1200], hint: [1400] })
})

test('the trainee learns what their room is worth, but not in a room that they have left', async () => {
  const heard = []
  const { trip, dungeon } = start({ replies: ['e7e5', 'b8c6'], merits: { b1c3: 3 } })
  const [first, second] = [at('e2e4', 'e7e5'), at('e2e4', 'e7e5', 'g1f3', 'b8c6')]
  trip.onAppraise = () => heard.push(trip.key)
  // What is known of the first room only comes once the trainee is in the second one.
  const { grades } = trip.analyst
  const late = []
  trip.analyst.grades = line => (line.length === 2 && !late.length ? new Promise(resolve => late.push(() => resolve(grades(line)))) : grades(line))
  await turn(trip, 'e2e4')
  assert.deepEqual(dungeon.merits(first), null)
  await turn(trip, 'g1f3')
  late[0]()
  await new Promise(setImmediate)
  assert.deepEqual([heard, dungeon.merits(second).b1c3], [[second], 3])
  assert.equal(dungeon.merits(first).b1c3, 3, 'what was missed there is remembered')
})

test('neither mistakes nor their refutations earn anything', async () => {
  const { trip, dungeon } = start({ replies: ['e7e5'], moves: { g2g4: -250 } })
  await turn(trip, 'e2e4')
  await trip.play('g2g4')
  assert.deepEqual([trip.earned, dungeon.quest.carried], [null, 1])
  await refute(trip)
  await trip.goBack()
  assert.deepEqual([trip.earned, dungeon.quest.carried], [null, 1])
})

test('a mistake lowers the multiplier, and a slip in its refutation does not', async () => {
  const { trip, dungeon: { quest } } = start({ replies: ['e7e5'], moves: { g2g4: -250, a7a6: -400 }, better: 'd7d5' })
  quest.state.points = 18
  await turn(trip, 'e2e4')
  assert.deepEqual([trip.earned.count, quest.multiplier, trip.hasDropped], [5, 5, false])
  await trip.play('g2g4')
  assert.deepEqual([quest.multiplier, quest.points, trip.hasDropped, quest.carried], [3, 8, true, 5], 'what was earned stays')
  trip.analyst.best = async () => 250
  assert.equal(await trip.play('a7a6'), 'slip')
  assert.deepEqual([quest.points, trip.hasDropped], [8, false])
})

test('on unstable ground the trainee must play on, and clears it by getting out', async () => {
  const messy = at('e2e4', 'e7e5')
  const { trip, dungeon } = start({ replies: ['e7e5', 'b8c6', 'b8c6'], sharp: [messy] })
  await turn(trip, 'e2e4')
  assert.deepEqual([trip.free, dungeon.isCleared(messy), dungeon.quest.carried], [false, false, 1], 'with its loot in hand')
  await assert.rejects(trip.back())
  await turn(trip, 'g1f3')
  assert.ok(trip.free)
  await climb(trip)
  assert.ok(dungeon.isCleared(messy))
  assert.deepEqual([trip.key, trip.free], [messy, true], 'a cleared room holds no danger')
})

test('a chance that is easily missed is no danger, but a threat to the trainee is, even with a chance', async () => {
  for (const [best, missed, isInDanger] of [[300, 0, false], [300, -250, true], [0, -250, true], [-100, -400, true], [-300, -300, false]]) {
    const { trip } = start({ replies: ['e7e5'] })
    Object.assign(trip.analyst, { best: async () => best, isStable: async () => false, slips: async (line, holds) => (holds(missed, best) ? 0 : 0.3) })
    trip.analyst.judge = async () => ({ best: 0, cp: 0 })
    await turn(trip, 'e2e4')
    assert.deepEqual([trip.isInDanger, trip.free], [isInDanger, !isInDanger], `${best} to ${missed}`)
  }
})

test('danger holds from one unstable place to the next, until the trainee is known to be out of it', async () => {
  const messy = [at('e2e4', 'e7e5'), at('e2e4', 'e7e5', 'g1f3', 'b8c6')]
  const seen = []
  const { trip } = start({ replies: ['e7e5', 'b8c6', 'g8f6'], sharp: messy, onMove: () => seen.push(trip.isInDanger) })
  const during = async action => { seen.length = 0; await action(); return [...seen, trip.isInDanger] }
  assert.deepEqual(await during(() => turn(trip, 'e2e4')), [false, false, true])
  assert.deepEqual(await during(() => trip.walk('g1f3')), [true, true], 'also while the opponent waits')
  assert.deepEqual(await during(() => trip.reply()), [true, true])
  assert.deepEqual(await during(() => turn(trip, 'b1c3')), [true, true, false])
})

test('nothing is said of the ground while a mistake is played', async () => {
  const said = []
  const { trip } = start({ replies: ['e7e5'], sharp: [at('e2e4', 'e7e5')], moves: { g2g4: -250 }, onMove: () => said.push(trip.recovery ? null : standing(trip, true)) })
  await turn(trip, 'e2e4')
  said.length = 0
  await trip.play('g2g4')
  assert.deepEqual(said, [null])
})

test('ground that is dangerous to weak players can be safe for strong ones', async () => {
  for (const [level, free] of [[1, false], [8, true]]) {
    const storage = memoryStorage({ 'openings-dungeon': JSON.stringify({ level }) })
    const { trip, dungeon } = start({ replies: ['e7e5'], storage })
    trip.analyst.slips = async (line, holds, rating) => (rating < 1500 ? 0.3 : 0.01)
    await turn(trip, 'e2e4')
    assert.deepEqual([dungeon.quest.level.number, trip.free], [level, free])
  }
})

test('a reply that was answered on an earlier trip is no ambush', async () => {
  const ambush = at('e2e4', 'c7c5')
  const { trip, dungeon } = start({ replies: ['d7d5', 'c7c5'], sharp: [ambush] })
  dungeon.clear([{ from: START, uci: 'e2e4', key: at('e2e4') }, { from: at('e2e4'), uci: 'c7c5', key: ambush }])
  await turn(trip, 'e2e4')
  assert.equal(await climb(trip), 'over')
})

test('whoever walks stops in every hall, and the opponent waits for them there', async () => {
  const [here, reply] = [at('e2e4'), at('e2e4', 'e7e5')]
  const { trip, storage } = start({ replies: ['e7e5', 'e7e5', 'b8c6'] })
  await turn(trip, 'e2e4')
  assert.equal(await trip.back(), 'back')
  assert.deepEqual([trip.key, trip.theirTurn, trip.isWalking, trip.free], [here, true, true, true])
  const resumed = start({ storage, replies: ['c7c5'] }).trip
  assert.deepEqual([resumed.key, resumed.isWalking], [here, true], 'even if the page is closed')
  assert.equal(await resumed.reply(), 'good')
  assert.equal(resumed.key, at('e2e4', 'c7c5'), 'until they are told to move')
  assert.equal(await trip.walk('e7e5'), 'good')
  assert.deepEqual([trip.key, trip.myTurn, trip.free], [reply, true, true])
  assert.equal(await trip.walk('g1f3'), 'good')
  assert.deepEqual([trip.key, trip.isWalking], [at('e2e4', 'e7e5', 'g1f3'), true])
  await trip.back()
  await trip.play('g1f3')
  assert.equal(trip.isWalking, false, 'a move on the board is answered')
})

test('whoever leaves a hall of the opponent may be ambushed, whichever way they go', async () => {
  const ambush = at('e2e4', 'c7c5')
  for (const leave of [trip => trip.back(), trip => trip.walk('e7e5')]) {
    const { trip } = start({ replies: ['e7e5', 'c7c5'], sharp: [ambush] })
    await turn(trip, 'e2e4')
    await trip.back()
    assert.equal(await leave(trip), 'ambush')
    assert.deepEqual([trip.key, trip.free], [ambush, false])
  }
  const { trip } = start({ replies: ['e7e5', 'd7d5'], sharp: [ambush] })
  await turn(trip, 'e2e4')
  await trip.back()
  assert.equal(await trip.walk('e7e5'), 'good', 'another reply is no ambush if it is safe')
  assert.equal(trip.key, at('e2e4', 'e7e5'))

  const black = start({ color: 'b', replies: ['e2e4', 'd2d4'], sharp: [at('d2d4')] }).trip
  await black.reply()
  await black.back()
  assert.equal(await black.back(), 'ambush', 'also out of the first hall')
})

test('who plays Black stops in the first hall, to try other first moves or to go on to town', async () => {
  const inFirstHall = async () => {
    const it = start({ color: 'b', replies: ['e2e4', 'd2d4', 'd2d4'] })
    assert.deepEqual([it.trip.free, it.trip.hallsToTown], [false, 1], 'nobody leaves before the first move')
    await it.trip.reply()
    assert.equal(it.trip.hallsToTown, 2)
    assert.equal(await it.trip.back(), 'back')
    return it
  }
  const isWaiting = trip => assert.deepEqual([trip.key, trip.outcome, trip.free, trip.isWalking, trip.theirTurn, trip.hallsToTown], [START, null, true, true, true, 1])
  for (const [leave, key] of [[trip => trip.walk('c2c4'), at('c2c4')], [trip => trip.reply(), at('d2d4')]]) {
    const { trip } = await inFirstHall()
    isWaiting(trip)
    assert.equal(await leave(trip), 'good')
    assert.deepEqual([trip.key, trip.myTurn], [key, true])
  }
  const { trip, storage } = await inFirstHall()
  isWaiting(start({ storage, color: 'b' }).trip)
  assert.equal(await trip.back(), 'over')
  assert.deepEqual([trip.outcome.result, trip.outcome.via], ['home', 'walk'])
})

test('who plays White may go to town from where they start, also after a mistake there', async () => {
  for (const errs of [false, true]) {
    const { trip, storage } = start({ moves: { g2g4: -250 } })
    if (errs) {
      await trip.play('g2g4')
      await refute(trip)
      await trip.goBack()
    }
    assert.deepEqual([trip.key, trip.free, trip.hallsToTown, trip.hearts], [START, true, 1, errs ? HEARTS - 1 : HEARTS])
    assert.equal(await trip.back(), 'over')
    assert.deepEqual([trip.outcome.result, trip.outcome.via], ['home', 'walk'])
    assert.equal(start({ storage }).trip.hearts, HEARTS)
  }
})

test('who climbs is only stopped if the one reply that the opponent picks is a threat, however many there could be', async () => {
  const threats = ['c7c5', 'd7d5', 'g7g5']
  for (const isCleared of [false, true]) {
    for (const reply of ['e7e5', 'a7a6', ...threats]) {
      const picked = []
      const { trip, dungeon } = start({
        sharp: threats.map(uci => at('e2e4', uci)),
        replies: async history => { picked.push(history.length); return picked.length === 1 ? 'e7e5' : reply },
      })
      const hall = [{ from: START, uci: 'e2e4', key: at('e2e4') }]
      if (isCleared) dungeon.clear(hall)
      await turn(trip, 'e2e4')
      const isThreat = threats.includes(reply)
      assert.equal(await climb(trip), isThreat ? 'ambush' : 'over', reply)
      assert.deepEqual(picked, [1, 1], 'they pick once')
      assert.equal(dungeon.isCleared(at('e2e4')), isCleared || !isThreat, 'a hall is cleared by getting up out of it')
      assert.equal(trip.isInDanger, isThreat)
    }
  }
})

test('checkmate answers the danger above it', async () => {
  const line = 'e2e4 e7e5 d1h5 b8c6 f1c4 g8f6 h5f7'.split(' ')
  const { trip } = start({ replies: async history => line[history.length], sharp: [2, 4, 6].map(ply => at(...line.slice(0, ply))) })
  for (const uci of ['e2e4', 'd1h5', 'f1c4']) await turn(trip, uci)
  await trip.play('h5f7')
  while (!trip.outcome) assert.ok(trip.free && ['back', 'over'].includes(await trip.back()))
})

test('danger that is left by a portal is still there', async () => {
  const [messy, won] = [at('e2e4', 'e7e5'), at('e2e4', 'e7e5', 'g1f3', 'b8c6')]
  const { trip, dungeon } = start({ replies: ['e7e5', 'b8c6'], sharp: [messy], winning: [won] })
  await turn(trip, 'e2e4')
  await turn(trip, 'g1f3')
  await trip.takePortal()
  assert.deepEqual([messy, won].map(key => dungeon.isCleared(key)), [false, true])
})

test('a stable advantage opens a portal, which is optional', async () => {
  const winning = [at('e2e4', 'f7f6')]
  const { trip } = start({ replies: ['f7f6', 'a7a6'], winning: [...winning, at('e2e4', 'f7f6', 'd2d4', 'a7a6')], moves: { d2d4: 300 } })
  await turn(trip, 'e2e4')
  assert.ok(trip.footing.portal && trip.free)
  assert.ok(trip.dungeon.isCleared(trip.key))
  assert.equal(trip.footing.cp, 300)
  await turn(trip, 'd2d4')
  assert.deepEqual([trip.earned, trip.dungeon.quest.carried], [null, 1], 'there is no loot in winning')
  assert.equal(await trip.takePortal(), 'over')
  assert.deepEqual([trip.outcome.result, trip.outcome.via, trip.outcome.cp], ['home', 'portal', 300])

  const calm = start({ replies: ['e7e5'] }).trip
  await turn(calm, 'e2e4')
  assert.equal(calm.footing.portal, false)
  await assert.rejects(calm.takePortal())
})

const refute = async trip => {
  while (!trip.paused) await (trip.myTurn ? trip.play((await trip.analyst.lines(trip.key))[0].uci) : trip.reply())
}

test('a small slip costs nothing', async () => {
  const { trip } = start({ replies: ['e7e5'], moves: { e2e4: -100 } })
  assert.equal(await turn(trip, 'e2e4'), 'good')
  assert.ok(trip.free)
})

test('a book move is never a mistake, however bad', async () => {
  const { trip } = start({ replies: ['e7e5'], moves: { g2g4: -250 }, theory: ['g2g4'] })
  assert.equal(await turn(trip, 'g2g4'), 'good')
  assert.equal(trip.recovery, null)
})

test('a mistake must be refuted, which leads back to where it was made', async () => {
  const { trip } = start({ replies: ['e7e5'], moves: { g2g4: -250 } })
  await turn(trip, 'e2e4')
  assert.equal(await trip.play('g2g4'), 'mistake')
  assert.deepEqual([trip.side, trip.free], ['b', false])
  await refute(trip)
  assert.equal(trip.outcome, null)
  await trip.goBack()
  assert.deepEqual([trip.key, trip.side, trip.refuted.san, trip.free], [at('e2e4', 'e7e5'), 'w', 'g4', true])
})

test('a refuted move is remembered, costs a heart again, and is forgiven once it proves sound', async () => {
  const [here, moves] = [at('e2e4', 'e7e5'), { g2g4: -250 }]
  const { trip, dungeon, storage } = start({ replies: ['e7e5', 'b8c6'], moves })
  await turn(trip, 'e2e4')
  for (const hearts of [HEARTS - 1, HEARTS - 2]) {
    assert.equal(await trip.play('g2g4'), 'mistake')
    assert.deepEqual([trip.hearts, dungeon.refuted(here)], [hearts, hearts === HEARTS - 1 ? [] : ['g2g4']], 'it takes a whole refutation')
    await refute(trip)
    assert.deepEqual([dungeon.refuted(here), start({ storage }).dungeon.refuted(here)], [['g2g4'], ['g2g4']])
    await trip.goBack()
  }
  assert.deepEqual(dungeon.refuted(START), [])
  delete moves.g2g4
  assert.equal(await turn(trip, 'g2g4'), 'good')
  assert.deepEqual(start({ storage }).dungeon.refuted(here), [])
})

test('running out of hearts loses the trip and its rooms, but not those brought home', async () => {
  const storage = memoryStorage()
  const first = start({ storage, replies: ['e7e5', 'e7e5'] })
  await turn(first.trip, 'e2e4')
  await climb(first.trip)
  const { trip, dungeon } = start({
    storage, hearts: 2, replies: ['e7e5', 'b8c6'], moves: { g2g4: -250, a7a6: -400 }, better: 'd7d5',
  })
  await turn(trip, 'e2e4')
  await turn(trip, 'g1f3')
  await trip.play('g2g4')
  trip.analyst.best = async () => 250
  assert.equal(await trip.play('a7a6'), 'over')
  assert.deepEqual([trip.outcome.result, trip.outcome.lost], ['died', 1])
  const { played, better } = trip.lesson
  assert.deepEqual([played.san, played.cp, better.san, better.cp], ['a6', -400, 'd5', 250])
  assert.deepEqual([dungeon.isCleared(at('e2e4', 'e7e5')), dungeon.isCleared(at('e2e4', 'e7e5', 'g1f3', 'b8c6'))], [true, false])
  assert.equal(start({ storage }).trip.key, START)
})

test('a mistake costs a heart, and so does each one in its refutation, which goes on from the same place', async () => {
  const { trip, storage } = start({ replies: ['e7e5'], moves: { g2g4: -250, a7a6: -400 }, better: 'd7d5' })
  await turn(trip, 'e2e4')
  assert.equal(trip.hearts, HEARTS)
  await trip.play('g2g4')
  assert.equal(trip.hearts, HEARTS - 1)
  const { key } = trip
  trip.analyst.best = async () => 250
  assert.equal(await trip.play('a7a6'), 'slip')
  assert.deepEqual([trip.hearts, trip.key, trip.myTurn, trip.outcome], [HEARTS - 2, key, true, null])
  await refute(trip)
  await trip.goBack()
  assert.equal(trip.hearts, HEARTS - 2, 'winning a battle heals nothing')
  assert.match(trip.record.toPgn(), /2\. g4 a6 \(/, 'the slip is a variation of its own')
  assert.equal(start({ storage }).trip.hearts, HEARTS - 2, 'nor does leaving the page')
})

test('weak moves that lose the edge of a refutation cost a heart once, and the last one shows the weakest', async () => {
  const { trip } = start({ replies: ['e7e5'], moves: { g2g4: -250 } })
  await turn(trip, 'e2e4')
  await trip.play('g2g4')
  const { key } = trip
  const kept = { a7a6: 300, b7b6: 580 }
  trip.analyst.judge = trip.analyst.confirm = async (key, uci) => ({ cp: kept[uci] ?? 600, best: 600, bestUci: 'd7d5' })
  trip.analyst.lines = async key => [{ uci: legal(key)[0], cp: 0 }]
  const lose = async () => {
    let result
    for (const [uci, best] of [['a7a6', 600], ['b7b6', 50]]) {
      trip.analyst.best = async () => best
      assert.equal(await trip.play(uci), 'good')
      result = await trip.reply()
    }
    return result
  }
  assert.equal(await lose(), 'sunk')
  assert.equal(trip.hearts, HEARTS - 2)
  for (const direction of [-1, 1, -1, -1]) trip.step(direction)
  assert.deepEqual([trip.key, trip.hearts, trip.myTurn], [key, HEARTS - 2, true], 'to look around is free')
  trip.dungeon.quest.state.hearts = 1
  assert.equal(await lose(), 'over')
  assert.deepEqual([trip.outcome.result, trip.key], ['died', key])
  assert.deepEqual(trip.lesson, { played: { uci: 'a7a6', san: 'a6', cp: 300 }, better: { uci: 'd7d5', san: 'd5', cp: 600 } })
})

test('each mistake is heard once, however often the trip is looked at while it happens', async () => {
  const heard = []
  let listen = () => {}
  const { trip } = start({ replies: ['e7e5'], moves: { g2g4: -250, a7a6: -400 }, better: 'd7d5', onMove: () => listen() })
  const hear = listenTo(trip)
  listen = () => heard.push(...hear().map(({ kind }) => kind).filter(kind => kind !== 'loot'))
  const after = async action => { heard.length = 0; await action; listen(); return [...heard] }
  assert.deepEqual(await after(turn(trip, 'e2e4')), [])
  assert.deepEqual(await after(trip.play('g2g4')), ['mistake'])
  trip.analyst.best = async () => 250
  assert.deepEqual(await after(trip.play('a7a6')), ['mistake'])
  assert.deepEqual(await after(refute(trip)), [])
})

test('an ambush is heard on every way into it, and no other reply is', async () => {
  const sharp = [at('e2e4', 'c7c5')]
  const heardOn = async (reply, leave) => {
    const { trip } = start({ replies: ['e7e5', reply], sharp })
    await turn(trip, 'e2e4')
    await trip.back()
    const hear = listenTo(trip)
    await leave(trip)
    return hear().map(({ kind }) => kind).filter(kind => kind !== 'loot')
  }
  for (const leave of [trip => trip.back(), trip => trip.walk('e7e5')]) {
    assert.deepEqual(await heardOn('c7c5', leave), ['ambush'])
    assert.deepEqual(await heardOn('d7d5', leave), [])
  }
})

test('a mistake with the last heart is death, and shows a better move', async () => {
  const { trip, storage } = start({ hearts: 1, replies: ['e7e5'], moves: { g2g4: -250 }, better: 'g1f3' })
  await turn(trip, 'e2e4')
  assert.equal(await trip.play('g2g4'), 'over')
  assert.deepEqual([trip.outcome.result, trip.hearts, trip.key, trip.side], ['died', 0, at('e2e4', 'e7e5'), 'w'])
  assert.deepEqual(trip.lesson, { played: { uci: 'g2g4', san: 'g4', cp: -250 }, better: { uci: 'g1f3', san: 'Nf3', cp: 0 } })
  assert.equal(start({ storage }).trip.hearts, HEARTS, 'the next trip starts afresh')
})

test('coming home heals', async () => {
  const { trip, dungeon } = start({ hearts: 1, replies: ['e7e5', 'e7e5'] })
  await turn(trip, 'e2e4')
  assert.equal(await climb(trip), 'over')
  assert.equal(dungeon.quest.hearts, HEARTS)
})

test('the rooms of a lost run come back once the trainee holds the place where they fell', async () => {
  const storage = memoryStorage()
  const { trip } = start({ storage, hearts: 2, replies: ['e7e5', 'b8c6'], moves: { g2g4: -250, a7a6: -400 }, better: 'd7d5' })
  await turn(trip, 'e2e4')
  await turn(trip, 'g1f3')
  await trip.play('g2g4')
  trip.analyst.best = async () => 250
  await trip.play('a7a6')
  const { trip: next, dungeon } = start({ storage, replies: ['e7e5', 'b8c6', 'g8f6'] })
  await turn(next, 'e2e4')
  assert.deepEqual([next.reclaimed, dungeon.quest.carried], [0, 0], 'it lies further on')
  await turn(next, 'g1f3')
  assert.deepEqual([next.reclaimed, dungeon.quest.carried, dungeon.graves], [2, 2, []])
  await turn(next, 'b1c3')
  assert.equal(next.reclaimed, 0)
})

test('loot found on unstable ground is dropped by dying there, and waits there', async () => {
  const messy = at('e2e4', 'e7e5')
  const script = { sharp: [messy], moves: { g2g4: -250, a7a6: -400 }, better: 'd7d5' }
  const { trip, storage } = start({ hearts: 2, replies: ['e7e5'], ...script })
  await turn(trip, 'e2e4')
  await trip.play('g2g4')
  trip.analyst.best = async () => 250
  await trip.play('a7a6')
  assert.deepEqual([trip.outcome.lost, trip.dungeon.graves[0].line], [1, ['e2e4', 'e7e5']])
  const { trip: next, dungeon } = start({ storage, replies: ['e7e5'], ...script })
  await turn(next, 'e2e4')
  assert.deepEqual([next.free, next.reclaimed, dungeon.quest.carried, dungeon.graves], [false, 1, 1, []])
})

test('leaving the page is no way out of a mistake', async () => {
  const { trip, storage } = start({ replies: ['e7e5'], moves: { g2g4: -250 } })
  await turn(trip, 'e2e4')
  await trip.play('g2g4')
  const { trip: resumed } = start({ storage, onMove: () => assert.fail('nothing is played by coming back') })
  resumed.line.onMove = () => {}
  assert.deepEqual([resumed.key, resumed.side, resumed.recovery.evals], [trip.key, 'b', [250]])
  await resumed.arrive()
  await refute(resumed)
  await resumed.goBack()
  assert.deepEqual([resumed.key, resumed.free], [at('e2e4', 'e7e5'), true])
  assert.equal(start({ storage }).trip.recovery, null)
})

test('a hint costs nothing beyond the mistake, and is there again after leaving the page', async () => {
  const script = { replies: ['e7e5'], moves: { g2g4: -250 }, hint: 'd7d5' }
  const { trip, storage } = start(script)
  await turn(trip, 'e2e4')
  await trip.play('g2g4')
  assert.deepEqual([trip.recovery.hint, trip.hearts], ['d7d5', HEARTS - 1])
  const { trip: resumed } = start({ ...script, storage })
  await resumed.arrive()
  assert.deepEqual([resumed.recovery.hint, resumed.hearts], ['d7d5', HEARTS - 1])
})

test('a mistake that is hard to punish is forgiven if the trainee wants that, but earns nothing', async () => {
  for (const forgiving of [false, true]) for (const hint of [null, 'd7d5']) {
    const { trip, dungeon } = start({ replies: ['e7e5', 'b8c6'], moves: { g2g4: -250 }, hint, forgiving })
    await turn(trip, 'e2e4')
    const { carried, points } = dungeon.quest
    const isForgiven = forgiving && !!hint
    assert.equal(await trip.play('g2g4'), isForgiven ? 'good' : 'mistake')
    assert.deepEqual([trip.hearts, !!trip.recovery, dungeon.quest.carried], [HEARTS - (isForgiven ? 0 : 1), !isForgiven, carried])
    if (!isForgiven) continue
    assert.deepEqual([trip.hasDropped, dungeon.quest.points], [false, points])
    assert.equal(await trip.reply(), 'good', 'the game goes on')
  }
})

test('a mistake that ends the game cannot be refuted', async () => {
  const line = ['e2e3', 'a7a5', 'd1h5', 'a8a6', 'h5a5', 'h7h5', 'h2h4', 'a6h6', 'a5c7', 'f7f6', 'c7d7', 'e8f7',
    'd7b7', 'd8d3', 'b7b8', 'd3h7', 'b8c8', 'f7g6']
  const { trip } = start({ replies: line.filter((_, i) => i % 2), moves: { c8e6: -500 } })
  for (const uci of line.filter((_, i) => i % 2 === 0)) await turn(trip, uci)
  assert.equal(await trip.play('c8e6'), 'over', 'stalemate')
  assert.equal(trip.outcome.result, 'died')
})

test('checkmate ends a trip one way or the other', async () => {
  const mated = start({ replies: ['e7e5', 'd8h4'] }).trip
  await turn(mated, 'f2f3')
  assert.equal(await turn(mated, 'g2g4'), 'over')
  assert.equal(mated.outcome.result, 'died')

  const { trip } = start({ color: 'b', replies: ['f2f3', 'g2g4', 'g2g4'] })
  await trip.reply()
  await turn(trip, 'e7e5')
  await trip.play('d8h4')
  assert.deepEqual([trip.theirTurn, trip.myTurn, trip.free, trip.footing.portal], [false, false, true, true])
  assert.equal(await trip.back(), 'back', 'the trainee may look around first')
})

// A game without repetitions that goes on for so many plies.
function longGame(plies, random) {
  const line = []
  const seen = new Set()
  let key = START
  while (line.length < plies) {
    const next = legal(key).map(uci => ({ uci, to: applyUci(key, uci).key })).filter(({ to }) => !seen.has(to) && !boardAt(to).isGameOver())
    const { uci, to } = next[Math.floor(random() * next.length)]
    line.push(uci)
    seen.add(key = to)
  }
  return line
}

test('however deep the trainee is, danger can be answered, dropped loot picked up, and doors stay open', async () => {
  const line = longGame(162, seeded(7919))
  for (const deep of [20, 60, 62, 100, 160]) {
    const storage = memoryStorage()
    const explorer = new Explorer(memoryStorage(), makeBook({}))
    const descend = async () => {
      const it = start({ storage, sharp: [at(...line.slice(0, deep))], replies: async history => line[history.length] })
      while (it.trip.history.length < deep) await (it.trip.myTurn ? it.trip.play(line[it.trip.history.length]) : it.trip.reply())
      return it
    }
    const lost = await descend()
    const { lost: count } = await lost.dungeon.die(lost.trip.history)
    const { trip, dungeon } = await descend()
    assert.deepEqual([trip.isInDanger, trip.reclaimed, dungeon.graves], [true, count, []], `ply ${deep}`)
    await turn(trip, line[deep])
    explorer.record('w', trip.history)
    assert.equal(await climb(trip), 'back')
    assert.deepEqual([trip.history.length, trip.free, trip.isInDanger], [deep, true, false], `ply ${deep}`)
    const door = new Castle({ book: makeBook({}), dungeon, explorer, advantage: 200 }).doors(line.slice(0, deep)).find(d => d.uci === line[deep])
    assert.deepEqual([door.isOpen, door.isCleared], [true, true], `ply ${deep}`)
  }
})

test('closing the page keeps the place', async () => {
  const { trip, storage } = start({ replies: ['e7e5'] })
  await turn(trip, 'e2e4')
  const resumed = start({ storage }).trip
  assert.deepEqual([resumed.key, resumed.myTurn], [trip.key, true])
  await resumed.arrive()
  assert.equal(resumed.free, true)
})

test('whatever happens on random trips, the rules hold', async () => {
  for (const color of ['w', 'b']) for (let seed = 1; seed <= 5; seed++) {
    const random = seeded(seed * 7919)
    const pick = list => list[Math.floor(random() * list.length)]
    const storage = memoryStorage()
    const risks = new Map()
    const analyst = {
      best: async key => (key.length % 11 === 0 ? 300 : 0),
      slips: async line => risks.get(at(...line)) ?? risks.set(at(...line), random() < 0.6 ? 0 : 1).get(at(...line)),
      isStable: async () => random() < 0.5,
      hint: async () => pick([null, 'a2a3']),
      lines: async key => [{ uci: pick(legal(key)), cp: 0 }],
      grades: async line => ({ merits: Object.fromEntries(legal(at(...line)).map(uci => [uci, pick([0, 1, 2, 3])])) }),
    }
    analyst.judge = analyst.confirm = async key => ({ best: 0, cp: pick([0, 0, 0, -60, -100, -250]), bestUci: legal(key)[0] })
    const dungeon = new Dungeon(new Quest(storage), color, async () => ({}))
    const banked = new Set()
    for (let n = 0; n < 6; n++) {
      let wasInDanger = false
      const trip = new Expedition({
        analyst, dungeon, color, advantage: 200, forgiving: n % 2 === 1, random, opponent: async h => pick(legal(h.at(-1)?.key ?? START)),
        onMove: () => { if (!trip.recovery && !trip.outcome) assert.equal(trip.isInDanger, wasInDanger, 'a move alone does not change the danger') },
      })
      assert.equal(trip.key, START)
      assert.equal(trip.hearts, HEARTS)
      for (let i = 0; i < 50 && !trip.outcome; i++) {
        const { hearts } = trip
        const { carried } = dungeon.quest
        let result = null
        if (trip.paused) await trip.goBack()
        else if (trip.recovery && (trip.recovery.isSunk || random() < 0.2)) trip.step(trip.recovery.isSunk ? -1 : pick([-1, 1]))
        else if (trip.free && random() < 0.4) {
          if (trip.footing?.portal && random() < 0.3) await trip.takePortal()
          else {
            const isAnswered = turnOf(trip.key) !== color
            const result = await trip.back()
            if (result === 'back' && isAnswered) assert.ok(trip.free && dungeon.isCleared(trip.key), 'who has an answer may go on')
          }
        } else if (!trip.recovery && (trip.myTurn || trip.theirTurn) && random() < 0.4) result = await trip.walk(pick(legal(trip.key)))
        else if (trip.myTurn) result = await trip.play(pick(legal(trip.key)))
        else if (trip.theirTurn) result = await trip.reply()
        if (!trip.outcome) assert.equal(trip.hearts, hearts - (['mistake', 'slip', 'sunk'].includes(result) ? 1 : 0))
        assert.equal(trip.hearts === 0, trip.outcome?.result === 'died')
        if (result && !trip.outcome) assert.equal(dungeon.quest.carried - carried, (turnOf(trip.key) === color ? 0 : trip.earned?.count ?? 0) + trip.reclaimed, 'loot comes from moves and graves alone')
        if (!trip.outcome && !trip.recovery && trip.myTurn && trip.key !== START) {
          assert.equal(trip.free, trip.footing.stable || dungeon.isCleared(trip.key))
          assert.equal(turnOf(trip.key), color)
          assert.equal(trip.isInDanger, !trip.free)
          wasInDanger = trip.isInDanger
        }
        if (trip.recovery || trip.outcome) assert.equal(trip.isInDanger, false)
        if (trip.outcome?.result === 'died') assert.ok(hearts === 1 || boardAt(trip.key).isGameOver())
      }
      const cleared = new Set(Object.keys(dungeon.side.rooms).filter(key => dungeon.isCleared(key)))
      if (trip.outcome?.result === 'died') assert.deepEqual(cleared, banked)
      if (trip.outcome?.result === 'home') {
        assert.ok([...banked].every(key => cleared.has(key)))
        cleared.forEach(key => banked.add(key))
      }
      if (!trip.outcome) await dungeon.die([])
    }
  }
})

test('the trainee is not shown that the opponent blundered until they have made use of it', async () => {
  const line = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6']
  const blunder = at(...line.slice(0, 4))
  const standsAfter = async (last, options) => {
    const { trip } = start({ replies: [line[1], line[3], line[5]], isCalm: false, ...options })
    for (const move of last) await turn(trip, move)
    return trip.stands
  }
  const missed = { [blunder]: 400 }
  const used = { ...missed, [at(...line.slice(0, 5))]: -400, [at(...line)]: 400 }
  const [two, three] = [[line[0], line[2]], [line[0], line[2], line[4]]]
  assert.equal(await standsAfter(two, { evals: missed }), 0)
  assert.equal(await standsAfter(three, { evals: missed }), 0)
  assert.equal(await standsAfter(three, { evals: used }), 400)
  assert.equal(await standsAfter(two, { evals: missed, isCalm: true }), 400, 'a portal shows it anyway')
})

test('whoever draws by their own move stands level', async () => {
  const shuffle = ['g1f3', 'g8f6', 'f3g1', 'f6g8']
  const line = [...shuffle, ...shuffle, 'g1f3']
  const evals = Object.fromEntries(line.map((_, i) => [at(...line.slice(0, i)), 200]))
  const { trip } = start({ evals, isCalm: false, replies: line.filter((_, i) => i % 2) })
  for (const move of line.slice(0, -1).filter((_, i) => i % 2 === 0)) await turn(trip, move)
  await trip.play(line.at(-1))
  assert.deepEqual([trip.line.isOver, trip.stands], [true, 0])
})

test('whoever is mated leaves no loot behind, but one who fails in a battle does', async () => {
  const { trip, dungeon } = start({ replies: ['e7e5', 'd8h4'] })
  await turn(trip, 'f2f3')
  await turn(trip, 'g2g4')
  assert.deepEqual([trip.outcome.result, trip.outcome.lost, trip.outcome.isGone, dungeon.graves], ['died', 2, true, []])
  const { trip: other, dungeon: there } = start({ replies: ['e7e5'], hearts: 1, moves: { g2g4: -250 } })
  await turn(other, 'f2f3')
  await other.play('g2g4')
  assert.deepEqual([other.outcome.lost, other.outcome.isGone, there.graves.length], [1, false, 1])
})

test('a hall always shows how the last move of the trainee left them, on the way down, up, after a pause and in danger', async () => {
  const line = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6', 'b5a4', 'g8f6']
  const placeAt = ply => at(...line.slice(0, ply))
  const evals = Object.fromEntries(line.map((_, i) => [placeAt(i + 1), 37 * (i + 1) * (-1) ** (i >> 1)]))
  for (const [color, length] of [['w', 8], ['b', 7]]) {
    const isMine = ply => ply % 2 === (color === 'w' ? 0 : 1)
    const left = ply => (ply < 2 && isMine(ply) ? 0 : ply && 0 - evals[placeAt(isMine(ply) ? ply - 1 : ply)])
    const options = { color, evals, isCalm: false, sharp: [placeAt(isMine(4) ? 4 : 5)], storage: memoryStorage(), replies: async history => line[history.length] }
    const { trip } = start(options)
    const check = (it, way) => assert.equal(it.stands, left(it.history.length), `${color}, ${way}, ply ${it.history.length}`)
    let dangers = 0
    if (color === 'b') await trip.reply()
    for (;;) {
      check(trip, 'down')
      dangers += trip.isInDanger
      const { trip: later } = start(options)
      await later.arrive()
      check(later, 'after a pause')
      if (trip.history.length === length) break
      await turn(trip, line[trip.history.length])
    }
    assert.equal(dangers, 1)
    while (await trip.back() === 'back') check(trip, 'up')
    assert.equal(trip.outcome.result, 'home')
  }
})

// A trip judged by a real analyst, whose engine finds evals up to `spread` that only depend on the place. `searches` are the places it was asked about.
function searched({ seed, color, storage = memoryStorage(), spread = 60 }) {
  const random = seeded(seed * 7919)
  const searches = []
  const engine = {
    grade: async (key, { lines, only = [] }) => {
      searches.push(key)
      const moves = only.length ? only : legal(key)
      return Object.fromEntries(moves.map(uci => [uci, Math.round(spread * (2 * chanceOf(`${key} ${uci}`) - 1))]).sort((a, b) => b[1] - a[1]).slice(0, lines))
    },
  }
  const predict = async (rating, line) => {
    const moves = legal(at(...line))
    return Object.fromEntries(moves.map(uci => [uci, 1 / moves.length]))
  }
  const dungeon = new Dungeon(new Quest(storage), color, predict)
  const opponent = async (history, luck) => { const moves = legal(history.at(-1)?.key ?? START); return moves[Math.floor(luck() * moves.length)] }
  const trip = new Expedition({ analyst: new Analyst(makeBook({}), engine, { predict }), dungeon, opponent, color, advantage: 150, random })
  return { trip, searches, storage, random }
}

test('who climbs all the way after one pause waits for no search, also on a trip that was resumed', async () => {
  const seen = { home: 0, ambush: 0, resumed: 0 }
  for (let seed = 1; seed <= 40; seed++) {
    const color = 'wb'[seed % 2]
    let it = searched({ seed, color })
    await it.trip.arrive()
    while (it.trip.line.length < 8 + seed % 3) {
      if (it.trip.theirTurn) await it.trip.reply()
      else { const moves = legal(it.trip.key); await it.trip.play(moves[Math.floor(it.random() * moves.length)]) }
    }
    if (seed % 4 > 1) {
      it = searched({ seed, color, storage: it.storage })
      await it.trip.arrive()
      seen.resumed++
    }
    const { trip, searches } = it
    await trip.foresee()
    await new Promise(setImmediate)
    let result = null
    while (trip.free && result !== 'ambush') {
      searches.length = 0
      result = await trip.back()
      if (result !== 'ambush') assert.deepEqual(searches, [], `seed ${seed}, to ply ${trip.line.length}`)
    }
    if (trip.outcome) seen.home++
    if (result === 'ambush') seen.ambush++
  }
  assert.ok(seen.home >= 5 && seen.resumed >= 5, JSON.stringify(seen))
})

test('looking ahead starts with the nearest places, and ends once the trainee goes elsewhere', async () => {
  const asked = []
  const { trip } = searched({ seed: 1, color: 'w', spread: 0 })
  const { opponent } = trip
  for (const uci of ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5']) await trip.walk(uci)
  trip.opponent = (history, luck) => { asked.push(history.length); return opponent(history, luck) }
  await trip.foresee()
  assert.deepEqual(asked, [5, 3, 1])
  asked.length = 0
  const looking = trip.foresee()
  trip.line.rewind(4)
  await looking
  assert.ok(asked.length <= 1)
})

test('the opponent plays what was foreseen, and then thinks again', async () => {
  const played = new Set()
  for (let seed = 1; seed <= 20; seed++) {
    const { trip } = searched({ seed, color: 'w', spread: 0 })
    const { opponent } = trip
    let foreseen
    trip.opponent = async (...asked) => (foreseen = await opponent(...asked))
    await trip.walk('e2e4')
    const replies = []
    for (let i = 0; i < 2; i++) {
      await trip.foresee()
      const expected = foreseen
      await trip.reply()
      assert.equal(trip.history.at(-1).uci, expected)
      replies.push(expected)
      await trip.back()
    }
    played.add(replies[0] === replies[1])
  }
  assert.ok(played.has(false))
})

test('who climbs into checkmate dies there', async () => {
  const line = ['f2f3', 'e7e5', 'g2g4', 'd8h4']
  const { trip } = searched({ seed: 1, color: 'w', spread: 0 })
  trip.opponent = async history => line[history.length]
  for (const uci of line.slice(0, 3)) await trip.walk(uci)
  assert.equal(await trip.back(), 'over')
  assert.deepEqual([trip.outcome.result, trip.key], ['died', at(...line)])
})
