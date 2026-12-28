import test from 'node:test'
import assert from 'node:assert/strict'
import { listenTo } from '../cues.js'

const goal = 500
const trip = ({ carried = 0, ...rest } = {}) => ({ recovery: null, outcome: null, footing: null, free: false, history: [], dungeon: { quest: { carried, goal } }, ...rest })

// What is heard as a game goes through some states, looking at each of them twice.
function heard(first, ...states) {
  const game = { ...first }
  const hear = listenTo(game)
  return [first, ...states].flatMap(state => {
    Object.assign(game, state)
    return [...hear(), ...hear()]
  })
}

test('each key event is heard once, as what it is', () => {
  const recovery = {}
  assert.deepEqual(heard(trip(), trip({ carried: 1 }), trip({ carried: 8 })), [{ kind: 'loot', count: 1 }, { kind: 'loot', count: 7 }])
  assert.deepEqual(heard(trip(), trip({ recovery }), trip(), trip({ recovery: {} })), [{ kind: 'mistake' }, { kind: 'mistake' }])
  assert.deepEqual(heard(trip({ hearts: 3 }), trip({ hearts: 2, recovery }), trip({ hearts: 1, recovery })), [{ kind: 'mistake' }, { kind: 'mistake' }], 'and so is a slip')
  assert.deepEqual(heard(trip({ carried: 3, recovery }), trip({ recovery, outcome: { result: 'died', lost: 3 } })), [{ kind: 'death' }])
  assert.deepEqual(heard(trip({ carried: 3 }), trip({ outcome: { result: 'home', banked: 3 } })), [{ kind: 'loot', count: 3 }])
})

test('each ambush is heard once, with the loot that lies there', () => {
  const ambush = { kind: 'ambush' }
  assert.deepEqual(heard(trip({ ambushes: 0 }), trip({ ambushes: 1 }), trip({ ambushes: 2, carried: 4 })), [ambush, ambush, { kind: 'loot', count: 4 }])
})

test('a portal is heard when it opens, and again only if there was none in between', () => {
  const open = { footing: { portal: true }, free: true, history: [1, 2] }
  const calm = { footing: { portal: false }, free: true, history: [1, 2] }
  const moving = { footing: null, free: false, history: [1, 2, 3] }
  const portal = { kind: 'portal' }
  assert.deepEqual(heard(trip(), trip(moving), trip(open)), [portal], 'on the first move')
  assert.deepEqual(heard(trip(), trip(open), trip(moving), trip(open)), [portal], 'playing on')
  assert.deepEqual(heard(trip(), trip(open), trip(moving), trip(calm), trip(open)), [portal, portal])
  assert.deepEqual(heard(trip(), trip({ ...open, carried: 2 })), [portal, { kind: 'loot', count: 2 }], 'with the loot on the way')
  assert.deepEqual(heard(trip(moving), trip(open), trip(moving), trip(open)), [], 'coming back to a trip where it is open')
})

test('loot that opens a level sounds like all that it took', () => {
  assert.deepEqual(heard(trip({ carried: 3 }), trip({ outcome: { result: 'home', banked: 3, rose: true } })), [{ kind: 'loot', count: goal }])
})

test('nothing is heard when nothing new happens', () => {
  assert.deepEqual(heard(trip({ carried: 9, recovery: {} })), [], 'coming back to a trip')
  assert.deepEqual(heard(trip(), trip({ outcome: { result: 'home', banked: 0 } })), [], 'coming home with nothing')
  assert.deepEqual(heard({ recovery: null, outcome: null }, { outcome: { result: 'won' } }), [], 'practice has no loot')
})
