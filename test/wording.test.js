import test from 'node:test'
import assert from 'node:assert/strict'
import { describeTrip } from '../dungeonview.js'
import { MATE_CP } from '../engine.js'
import { evalFor, limitFor } from '../wording.js'

test("evals are told from White's side, whoever they are for", () => {
  assert.deepEqual([evalFor('w', 430), evalFor('b', 430)], ['+4.3', '−4.3'])
  assert.deepEqual([evalFor('w', -20), evalFor('b', -20)], ['−0.2', '+0.2'])
  assert.deepEqual([evalFor('w', 0), evalFor('b', 0), evalFor('b', 4)], ['+0.0', '+0.0', '+0.0'])
  assert.deepEqual([evalFor('w', MATE_CP), evalFor('b', MATE_CP), evalFor('w', -Infinity)], ['Mate', '−Mate', '−Mate'])
  assert.deepEqual([limitFor('w', 200), limitFor('b', 200)], ['above +2.0', 'below −2.0'])
})

test('a trip as Black tells its evals from the side of White', () => {
  const about = { level: { number: 1, name: 'The Open File' }, goal: 0.7, score: 3, color: 'b' }
  const home = describeTrip({ result: 'home', via: 'portal', cp: 250, banked: 1, cleared: 0.2, rose: false }, about)
  assert.match(home.reason, /−2\.5/)
  // White refutes a mistake of Black.
  const lesson = { played: { san: 'a3', cp: -100 }, better: { san: 'Qxe5', cp: 400 } }
  const { reason } = describeTrip({ result: 'died', lost: 1 }, { ...about, lesson })
  assert.match(reason, /a3 leaves −1\.0, and Qxe5 was \+4\.0/)
})
