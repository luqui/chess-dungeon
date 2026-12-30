import test from 'node:test'
import assert from 'node:assert/strict'
import { HINTS, Hints, encounterAfter, encounterIn } from '../hints.js'
import { hints as texts } from '../voice.js'
import { memoryStorage, seeded } from './fixture.js'

const pick = (list, random) => list[Math.floor(random() * list.length)]

test('each hint is given the first time that it comes up, and at no other place, also after the game was closed', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const random = seeded(seed * 7919)
    const storage = memoryStorage()
    let hints = new Hints(storage)
    const first = new Map()
    for (let step = 0, place = 0; step < 100; step++) {
      if (random() < 0.6) place++
      if (random() < 0.1) hints = new Hints(storage)
      const id = pick([null, ...HINTS], random)
      const isNew = !!id && !first.has(id)
      if (isNew) first.set(id, place)
      const isGiven = hints.comesUp(id, place)
      if (isNew) assert.ok(isGiven, `seed ${seed}, step ${step}`)
      if (isGiven) assert.equal(first.get(id), place, `seed ${seed}, step ${step}`)
      if (isGiven) assert.ok(hints.comesUp(id, place), 'it stays while the trainee does')
    }
    assert.deepEqual(hints.met, HINTS.filter(id => first.has(id)))
  }
})

test('a hint comes again for whoever is reminded, or forgets them all', () => {
  const hints = new Hints(memoryStorage())
  hints.comesUp('threat', 'here')
  assert.ok(!hints.comesUp('threat', 'there'))
  hints.remind('threat', 'there')
  assert.ok(hints.comesUp('threat', 'there'))
  hints.forget()
  assert.deepEqual(hints.met, [])
  assert.ok(hints.comesUp('threat', 'elsewhere'))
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
