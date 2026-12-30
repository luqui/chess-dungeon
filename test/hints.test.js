import test from 'node:test'
import assert from 'node:assert/strict'
import { HINTS, Hints, encountersAfter, encountersIn } from '../hints.js'
import { SUBJECTS } from '../hintview.js'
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
      const id = pick(HINTS, random)
      assert.equal(hints.meet(id), !met.has(id), `seed ${seed}, step ${step}`)
      met.add(id)
      assert.deepEqual(hints.met, HINTS.filter(id => met.has(id)))
    }
  }
})

test('what the trainee comes upon is what stands in their way, and else all that is new', () => {
  const footing = { stable: true, portal: false }
  const calm = { free: true, stands: 0, footing }
  const met = (more, about) => encountersIn({ ...calm, ...more }, { ...about })
  const rich = { carried: 9, multiplier: 2, marksLoot: true }
  assert.deepEqual(met({}), [])
  assert.deepEqual(met({}, { carried: 2 }), ['elos'])
  assert.deepEqual(met({}, rich), ['elos', 'multiplier', 'grave'])
  assert.deepEqual(met({ stands: -400 }, { carried: 2 }), ['lantern', 'elos'])
  assert.deepEqual(met({ stands: -400, footing: { ...footing, portal: true } }), ['portal'])
  assert.deepEqual(met({ free: false, isInDanger: true }, rich), ['threat'])
  assert.deepEqual(met({ free: false, isInDanger: true }, { ...rich, isAmbushed: true }), ['ambush', 'threat'], 'first why they are there')
  assert.deepEqual(met({ free: false, isInDanger: true, stands: -400 }, rich), ['threat'], 'nobody can turn back from a threat')
  assert.deepEqual(met({ free: false, isInDanger: true, footing: null }), [], 'nobody knows yet')
  assert.deepEqual(met({ free: false, footing: null }, rich), ['grave'], 'at the gate')
  assert.deepEqual(met({ free: false, recovery: {} }, rich), ['battle'])
  for (const over of [{ done: true }, { isSunk: true }]) assert.deepEqual(met({ free: false, recovery: over }, rich), [])
  assert.deepEqual(met({}, { hasStumbled: true }), ['stumble'], 'once the battle is over')
  assert.deepEqual(met({ free: false, isInDanger: true }, { hasStumbled: true }), ['threat', 'stumble'])
  assert.deepEqual(met({ free: false, outcome: {}, recovery: {} }, rich), [])
  assert.deepEqual([{ lost: 3 }, { lost: 3, isGone: true }, { lost: 0 }].map(trip => encountersAfter({ result: 'died', ...trip })), [['death'], [], []])
})

test('every hint has its words, and something to point at', () => {
  for (const known of [texts, SUBJECTS]) assert.deepEqual(Object.keys(known).sort(), [...HINTS].sort())
})
