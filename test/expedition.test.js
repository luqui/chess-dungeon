import test from 'node:test'
import assert from 'node:assert/strict'
import { Dungeon } from '../dungeon.js'
import { Expedition, FULL_HEALTH, harmOf } from '../expedition.js'
import { START, applyUci, boardAt, turnOf } from '../book.js'
import { at, memoryStorage, seeded } from './fixture.js'

// Everything is level and calm, but for the evals of `moves` and the `sharp` positions.
// In `winning` positions the trainee stands at +3.
function scripted({ moves = {}, sharp = [], winning = [], better = 'a2a3' } = {}) {
  async function judge(key, uci) {
    const best = await this.best(key)
    return { cp: moves[uci] ?? best, best, bestUci: better }
  }
  return {
    judge, confirm: judge,
    best: async key => (winning.includes(key) ? 300 : 0),
    lines: async key => [{ uci: boardAt(key).moves({ verbose: true })[0].lan, cp: 0 }],
    survives: async key => !sharp.includes(key),
    isStable: async () => true,
  }
}
function start({ replies = [], color = 'w', storage = memoryStorage(), random, ...script } = {}) {
  const dungeon = new Dungeon(storage, color, async () => ({}))
  const opponent = Array.isArray(replies) ? async () => replies.shift() : replies
  const trip = new Expedition({ analyst: scripted(script), dungeon, opponent, color, advantage: 200, random })
  return { trip, dungeon, storage }
}
const turn = async (trip, uci) => { const result = await trip.play(uci); return result === 'good' ? trip.reply() : result }

test('harm follows what a move gives away, and near-best moves are free', () => {
  assert.equal(harmOf(0, 0), 0)
  assert.equal(harmOf(30, 25), 0)
  const harms = [-50, -100, -200, -400].map(cp => harmOf(0, cp))
  assert.ok(harms.every((h, i) => h > (harms[i - 1] ?? 0)), harms.join())
  assert.ok(harmOf(900, 700) < harmOf(100, -100), 'pawns matter less in a decided game')
})

test('on stable ground the trainee may go back, and clears the rooms behind them', async () => {
  const { trip, dungeon } = start({ replies: ['e7e5', 'b8c6', 'b8c6', 'e7e5'] })
  assert.equal(trip.free, false, 'there is nothing behind the town')
  await turn(trip, 'e2e4')
  assert.deepEqual([trip.free, dungeon.isCleared(at('e2e4', 'e7e5'))], [true, true])
  await turn(trip, 'g1f3')
  assert.equal(await trip.back(), 'back')
  assert.deepEqual([trip.key, trip.free], [at('e2e4', 'e7e5'), true])
  assert.equal(await trip.back(), 'over')
  assert.deepEqual([trip.outcome.result, trip.outcome.banked], ['home', 2])
})

test('on unstable ground the trainee must play on, and clears it by getting out', async () => {
  const messy = at('e2e4', 'e7e5')
  const { trip, dungeon } = start({ replies: ['e7e5', 'b8c6', 'b8c6'], sharp: [messy] })
  await turn(trip, 'e2e4')
  assert.deepEqual([trip.free, dungeon.isCleared(messy)], [false, false])
  await assert.rejects(trip.back())
  await turn(trip, 'g1f3')
  assert.ok(trip.free && dungeon.isCleared(messy))
  await trip.back()
  assert.deepEqual([trip.key, trip.free], [messy, true], 'a cleared room holds no danger')
})

test('on the way back a new reply can be an ambush, but not one to a cleared room', async () => {
  const ambush = at('e2e4', 'c7c5')
  const { trip, dungeon } = start({ replies: ['e7e5', 'c7c5', 'b8c6', 'b8c6', 'e7e5'], sharp: [ambush] })
  await turn(trip, 'e2e4')
  assert.equal(await trip.back(), 'ambush')
  assert.deepEqual([trip.key, trip.free], [ambush, false])
  await turn(trip, 'g1f3')
  await trip.back()
  assert.ok(dungeon.isCleared(ambush))
  assert.equal(await trip.back(), 'over')

  const again = start({ replies: ['d7d5', 'c7c5'], sharp: [ambush] })
  again.dungeon.clear([{ from: START, uci: 'e2e4', key: at('e2e4') }, { from: at('e2e4'), uci: 'c7c5', key: ambush }])
  await turn(again.trip, 'e2e4')
  assert.equal(await again.trip.back(), 'over')
})

test('a stable advantage opens a portal, which is optional', async () => {
  const winning = [at('e2e4', 'f7f6')]
  const { trip } = start({ replies: ['f7f6', 'a7a6'], winning, moves: { d2d4: 300 } })
  await turn(trip, 'e2e4')
  assert.ok(trip.footing.portal && trip.free)
  assert.equal(await trip.takePortal(), 'over')
  assert.deepEqual([trip.outcome.result, trip.outcome.via], ['home', 'portal'])

  const hurt = start({ replies: ['f7f6'], winning, moves: { e2e4: -100 } }).trip
  await turn(hurt, 'e2e4')
  assert.ok(hurt.health < FULL_HEALTH)
  await hurt.takePortal()
  assert.equal(hurt.health, FULL_HEALTH, 'the town heals')

  const calm = start({ replies: ['e7e5'] }).trip
  await turn(calm, 'e2e4')
  assert.equal(calm.footing.portal, false)
  await assert.rejects(calm.takePortal())
})

test('a mistake hurts, and refuting it heals half', async () => {
  const { trip, storage } = start({ moves: { g2g4: -250 } })
  const harm = harmOf(0, -250)
  assert.equal(await trip.play('g2g4'), 'mistake')
  assert.deepEqual([trip.health, trip.side], [FULL_HEALTH - harm, 'b'])
  assert.equal(start({ storage }).trip.health, FULL_HEALTH - harm, 'leaving the page does not undo it')
  while (!trip.paused) await (trip.myTurn ? trip.play('d7d5').catch(() => trip.play('e7e5')) : trip.reply())
  assert.equal(trip.recovery.result, 'refuted')
  assert.equal(trip.health, FULL_HEALTH - harm + Math.round(harm / 2))
  trip.goBack()
  assert.deepEqual([trip.key, trip.side, trip.refuted.san], [START, 'w', 'g4'])
})

test('failing to refute a mistake heals nothing, and shows how it goes', async () => {
  const { trip } = start({ moves: { g2g4: -250, a7a6: -400 }, better: 'd7d5' })
  await trip.play('g2g4')
  trip.analyst.best = async () => 250
  assert.equal(await trip.play('a7a6'), 'failed')
  assert.deepEqual([trip.paused, trip.lesson.better.san, trip.health], [true, 'd5', FULL_HEALTH - harmOf(0, -250)])
  trip.goBack()
  assert.deepEqual([trip.key, trip.lesson, trip.myTurn], [START, null, true])
})

test('without health the trip is lost, and so are its rooms, but not those brought home', async () => {
  const storage = memoryStorage()
  const first = start({ storage, replies: ['e7e5', 'e7e5'] })
  await turn(first.trip, 'e2e4')
  await first.trip.back()
  const { trip, dungeon } = start({ storage, replies: ['e7e5', 'b8c6'], moves: { b1a3: -100 } })
  assert.equal(trip.health, FULL_HEALTH)
  await turn(trip, 'e2e4')
  await turn(trip, 'g1f3')
  trip.health = 1
  assert.equal(await trip.play('b1a3'), 'over')
  assert.deepEqual([trip.outcome.result, trip.outcome.lost, trip.lesson.played.san], ['died', 1, 'Na3'])
  assert.deepEqual([dungeon.isCleared(at('e2e4', 'e7e5')), dungeon.isCleared(at('e2e4', 'e7e5', 'g1f3', 'b8c6'))], [true, false])
  assert.equal(start({ storage }).trip.key, START)
})

test('a last stand: refuting a mistake that took all health saves the trip', async () => {
  const { trip } = start({ moves: { g2g4: -250 } })
  trip.health = 1
  assert.equal(await trip.play('g2g4'), 'mistake')
  assert.equal(trip.outcome, null)
  while (!trip.paused) await (trip.myTurn ? trip.play('d7d5').catch(() => trip.play('e7e5')) : trip.reply())
  assert.ok(trip.health > 0)

  const lost = start({ moves: { g2g4: -250, a7a6: -400 }, better: 'd7d5' }).trip
  lost.health = 1
  await lost.play('g2g4')
  lost.analyst.best = async () => 250
  assert.equal(await lost.play('a7a6'), 'over')
  assert.equal(lost.outcome.result, 'died')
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

test('closing the page keeps the place and the health', async () => {
  const { trip, storage } = start({ replies: ['e7e5'], moves: { e2e4: -100 } })
  await turn(trip, 'e2e4')
  const resumed = start({ storage }).trip
  assert.deepEqual([resumed.key, resumed.health, resumed.myTurn], [trip.key, trip.health, true])
  await resumed.arrive()
  assert.equal(resumed.free, true)
})

test('whatever happens on random trips, the rules hold', async () => {
  for (const color of ['w', 'b']) for (let seed = 1; seed <= 5; seed++) {
    const random = seeded(seed * 7919)
    const pick = list => list[Math.floor(random() * list.length)]
    const legal = key => boardAt(key).moves({ verbose: true }).map(m => m.lan)
    const storage = memoryStorage()
    const calm = new Map()
    const analyst = {
      best: async key => (key.length % 11 === 0 ? 300 : 0),
      survives: async key => calm.get(key) ?? calm.set(key, random() < 0.6).get(key),
      isStable: async () => random() < 0.5,
      lines: async key => [{ uci: pick(legal(key)), cp: 0 }],
    }
    analyst.judge = analyst.confirm = async key => ({ best: 0, cp: pick([0, 0, 0, -60, -100, -250]), bestUci: legal(key)[0] })
    const dungeon = new Dungeon(storage, color, async () => ({}))
    const banked = new Set()
    for (let n = 0; n < 6; n++) {
      const trip = new Expedition({ analyst, dungeon, color, advantage: 200, random, opponent: async h => pick(legal(h.at(-1)?.key ?? START)) })
      assert.deepEqual([trip.health, trip.key], [FULL_HEALTH, START])
      for (let i = 0; i < 50 && !trip.outcome; i++) {
        const { health } = trip
        if (trip.paused) trip.goBack()
        else if (trip.free && random() < 0.4) {
          if (trip.footing.portal && random() < 0.3) await trip.takePortal()
          else await trip.back()
          assert.ok(trip.health === health || trip.outcome, 'walking neither hurts nor heals')
        } else if (trip.myTurn) await trip.play(pick(legal(trip.key)))
        else if (trip.theirTurn) await trip.reply()
        if (!trip.outcome && !trip.recovery && trip.myTurn && trip.key !== START) {
          assert.equal(trip.free, trip.footing.stable || dungeon.isCleared(trip.key))
          assert.equal(turnOf(trip.key), color)
        }
        assert.ok(trip.health <= FULL_HEALTH && (trip.health > 0 || trip.recovery || trip.outcome))
      }
      const cleared = new Set(Object.keys(dungeon.state.rooms).filter(key => dungeon.isCleared(key)))
      if (trip.outcome?.result === 'died') assert.deepEqual(cleared, banked)
      if (trip.outcome?.result === 'home') {
        assert.ok([...banked].every(key => cleared.has(key)))
        cleared.forEach(key => banked.add(key))
      }
      if (!trip.outcome) await dungeon.die([])
    }
  }
})
