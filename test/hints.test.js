import test from 'node:test'
import assert from 'node:assert/strict'
import { HINTS, Hints, encounterAfter, encounterIn } from '../hints.js'
import { hints as texts } from '../voice.js'
import { memoryStorage, seeded } from './fixture.js'

const pick = (list, random) => list[Math.floor(random() * list.length)]

test('each hint is met once, also after the game was closed, until all are forgotten', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const random = seeded(seed * 7919)
    const storage = memoryStorage()
    let hints = new Hints(storage)
    const met = new Set()
    for (let step = 0; step < 100; step++) {
      if (random() < 0.1) hints = new Hints(storage)
      if (random() < 0.05) {
        hints.forget()
        met.clear()
      }
      const id = pick([null, ...HINTS], random)
      assert.equal(hints.meet(id), !!id && !met.has(id), `seed ${seed}, step ${step}`)
      if (id) met.add(id)
      assert.deepEqual(hints.met, HINTS.filter(id => met.has(id)))
    }
  }
})

test('what the trainee comes upon is what stands in their way, or else what is new', () => {
  const footing = { stable: true, portal: false }
  const calm = { free: true, stands: 0, footing }
  const met = (more, about) => encounterIn({ ...calm, ...more }, { isDungeon: true, ...about })
  assert.equal(met({}), null)
  assert.equal(met({}, { carried: 2 }), 'elos')
  assert.equal(met({ stands: -400 }, { carried: 2 }), 'lantern')
  assert.equal(met({ stands: -400, footing: { ...footing, portal: true } }, { carried: 2 }), 'portal')
  assert.equal(met({ free: false, isInDanger: true }, { carried: 2 }), 'threat')
  assert.equal(met({ free: false, isInDanger: true, footing: null }), null, 'nobody knows yet')
  assert.equal(met({ free: false, recovery: {} }, { isDungeon: false }), 'mistake')
  for (const over of [{ recovery: { done: true } }, { recovery: { isSunk: true } }, { outcome: {}, recovery: {} }]) assert.equal(met({ free: false, ...over }), null)
  assert.equal(met({}, { isDungeon: false, carried: 2 }), null)
  assert.deepEqual([{ lost: 3 }, { lost: 3, isGone: true }, { lost: 0 }].map(trip => encounterAfter({ result: 'died', ...trip })), ['death', null, null])
})

test('every hint has its words', () => assert.deepEqual(Object.keys(texts), HINTS))
