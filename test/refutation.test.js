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
          assert.equal(await refuteWith(kept, { best, cp, advantage }), givenBack < 0.5 || kept >= advantage ? 'good' : 'failed',
            `${best} -> ${cp}, then ${kept} when ${advantage} is significant`)
        }
      }
    }
  }
})

test('an inaccuracy does not undo the refutation of a large mistake', async () => {
  assert.equal(await refuteWith(-60, { best: 400, cp: 0, advantage: 100 }), 'good')
})
