import test from 'node:test'
import assert from 'node:assert/strict'
import { winPercent } from '../book.js'
import { givesAway } from '../judgement.js'
import { Line } from '../line.js'
import { Refutation } from '../refutation.js'

// What comes of refuting a mistake with a move that leaves the refuting side at `kept`.
async function refuteWith(kept, { best, cp, advantage }) {
  const line = new Line({ moves: ['g2g4'] })
  const judge = async () => ({ cp: kept, best: Math.max(kept, -cp), bestUci: 'd7d5' })
  return new Refutation({ analyst: { judge, confirm: judge }, advantage, line, best, cp }).play('a7a6')
}

test('a refutation may give back up to half of what the mistake gave, or keep a significant advantage', async () => {
  const evals = [-600, -400, -150, 0, 50, 150, 400, 600]
  for (const advantage of [100, 150, 200, 300]) {
    for (const best of evals) {
      for (const cp of evals.filter(cp => cp < best && givesAway(winPercent(best), cp, advantage))) {
        for (let kept = -cp; kept > -cp - 700; kept -= 20) {
          const givenBack = (100 - winPercent(cp) - winPercent(kept)) / (winPercent(best) - winPercent(cp))
          if (Math.abs(givenBack - 0.5) < 1e-6) continue
          assert.equal(await refuteWith(kept, { best, cp, advantage }), givenBack < 0.5 || kept >= advantage ? 'good' : 'slip',
            `${best} -> ${cp}, then ${kept} when ${advantage} is significant`)
        }
      }
    }
  }
})

test('each move of a refutation has its own hint, or none', async () => {
  const line = new Line({ moves: ['g2g4'] })
  const hints = { 1: 'd7d5', 5: 'g8f6' }
  const asked = []
  const analyst = {
    judge: async (key, uci) => ({ cp: uci === 'a7a6' ? 0 : 400, best: 400, bestUci: 'd7d5' }),
    confirm: (key, uci) => analyst.judge(key, uci),
    best: async () => 400,
    isStable: async () => false,
    lines: async () => [{ uci: replies.shift() }],
    hint: async (moves, hold, rating) => { asked.push([moves.length, hold, rating]); return hints[moves.length] ?? null },
  }
  const replies = ['a2a3', 'b2b3']
  const refutation = new Refutation({ analyst, advantage: 150, helper: 1300, line, best: 0, cp: -400 })
  await refutation.look()
  assert.equal(refutation.hint, 'd7d5')
  assert.equal(await refutation.play('a7a6'), 'slip')
  assert.equal(refutation.hint, 'd7d5', 'it stays until a move holds')
  await refutation.play('d7d5')
  assert.equal(refutation.hint, null)
  await refutation.reply()
  assert.equal(refutation.hint, null, 'this one the trainee must find')
  await refutation.play('e7e5')
  await refutation.reply()
  assert.equal(refutation.hint, 'g8f6')
  assert.deepEqual(asked, [1, 3, 5].map(length => [length, refutation.hold, 1300]))
})

test('an inaccuracy does not undo the refutation of a large mistake', async () => {
  assert.equal(await refuteWith(-60, { best: 400, cp: 0, advantage: 100 }), 'good')
})

test('whoever lets the edge go has slipped, even if a closer look finds that no move holds, but the best move never is a slip', async () => {
  const hold = 150
  for (const best of [100, 140, 147, 149, 150, 194, 400]) {
    for (let cp = best; cp > best - 300; cp -= 7) {
      const line = new Line({ moves: ['g2g4'] })
      const analyst = {
        judge: async () => ({ cp, best: 194, bestUci: 'd7d5' }),
        confirm: async () => ({ cp, best, bestUci: 'd7d5' }),
      }
      const refutation = new Refutation({ analyst, advantage: hold, line, best: 0, cp: -600 })
      const isAsGood = winPercent(best) - winPercent(cp) <= 1
      assert.equal(await refutation.play('a7a6'), cp >= hold || (best < hold && isAsGood) ? 'good' : 'slip', `${cp} where the best is ${best}`)
    }
  }
})

test('the trainee is asked for a move only while some move holds', async () => {
  const replies = ['a2a3', 'b2b3', 'c2c3', 'd2d3', 'e2e3', 'f2f3']
  const moves = ['a7a6', 'b7b6', 'c7c6', 'd7d6', 'e7e6', 'f7f6']
  for (let lost = 1; lost <= moves.length; lost++) {
    const line = new Line({ moves: ['g2g4'] })
    const best = async () => (refutation.held < lost ? 400 : refutation.hold - 10)
    const analyst = {
      best,
      judge: async () => ({ cp: 400, best: 400, bestUci: 'd7d5' }),
      isStable: async () => false,
      lines: async () => [{ uci: replies[refutation.held - 1] }],
      hint: async () => null,
    }
    const refutation = new Refutation({ analyst, advantage: 150, helper: 1300, line, best: 0, cp: -400 })
    let result = 'good'
    while (result === 'good') {
      assert.ok(await best() >= refutation.hold, `no move holds after ${refutation.held}`)
      assert.equal(await refutation.play(moves[refutation.held]), 'good')
      result = await refutation.reply()
    }
    assert.deepEqual([result, refutation.held], ['refuted', lost])
  }
})
