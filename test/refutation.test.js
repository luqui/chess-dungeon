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
    hint: async (moves, hold, ratings) => { asked.push([moves.length, hold, ratings]); return hints[moves.length] ?? null },
  }
  const replies = ['a2a3', 'b2b3']
  const refutation = new Refutation({ analyst, advantage: 150, helpers: [1300, 1400], line, best: 0, cp: -400 })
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
  assert.deepEqual(asked, [1, 3, 5].map(length => [length, refutation.hold, [1300, 1400]]))
})

test('an inaccuracy does not undo the refutation of a large mistake', async () => {
  assert.equal(await refuteWith(-60, { best: 400, cp: 0, advantage: 100 }), 'good')
})
