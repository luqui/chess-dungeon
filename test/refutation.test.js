import test from 'node:test'
import assert from 'node:assert/strict'
import { applyUci, boardAt, turnOf, winPercent } from '../book.js'
import { randomFrom } from '../chance.js'
import { givesAway } from '../judgement.js'
import { Line } from '../line.js'
import { RECOVERY_MOVES, Refutation, isPunishable } from '../refutation.js'
import { at, seeded } from './fixture.js'

// What an analyst says of the answers to a refutation where these change nothing.
const calm = cp => ({ lines: async () => [{ uci: 'a2a3' }], best: async () => cp, isStable: async () => false })

// What comes of refuting a mistake with a move that leaves the refuting side at `kept`.
async function refuteWith(kept, { best, cp, advantage }) {
  const line = new Line({ moves: ['g2g4'] })
  const judge = async () => ({ cp: kept, best: Math.max(kept, -cp), bestUci: 'd7d5' })
  return new Refutation({ analyst: { judge, confirm: judge, ...calm(advantage) }, advantage, line, best, cp }).play('a7a6')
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

test('a mistake is punishable just when its refutation would not start with a hint', async () => {
  const seen = new Set()
  for (const advantage of [100, 200]) for (const best of [-150, 0, 300]) for (const cp of [-600, -300, 0]) {
    if (!givesAway(winPercent(best), cp, advantage)) continue
    // Players find a move that keeps less than this, or that is for those who are strong enough.
    for (const found of [0, 120, 250]) for (const helper of [1000, 1400]) {
      const analyst = { hint: async (moves, hold, rating) => (moves.join() === 'g2g4' && hold > found && rating < 1200 ? 'd7d5' : null) }
      const mistake = { analyst, advantage, helper, line: new Line({ moves: ['g2g4'] }), best, cp }
      const refutation = new Refutation(mistake)
      await refutation.look()
      const punishable = await isPunishable({ ...mistake, moves: ['g2g4'] })
      assert.equal(punishable, !refutation.hint)
      seen.add(punishable)
    }
  }
  assert.equal(seen.size, 2)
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
    lines: async key => [{ uci: replies[key] }],
    hint: async (moves, hold, rating) => { asked.push([moves.length, hold, rating]); return hints[moves.length] ?? null },
  }
  const replies = { [at('g2g4', 'd7d5')]: 'a2a3', [at('g2g4', 'd7d5', 'a2a3', 'e7e5')]: 'b2b3' }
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
        ...calm(hold),
      }
      const refutation = new Refutation({ analyst, advantage: hold, line, best: 0, cp: -600 })
      const isAsGood = winPercent(best) - winPercent(cp) <= 1
      assert.equal(await refutation.play('a7a6'), cp >= hold || (best < hold && isAsGood) ? 'good' : 'slip', `${cp} where the best is ${best}`)
    }
  }
})

const legal = key => boardAt(key).moves({ verbose: true }).map(m => m.lan)

// An analyst of a world where each position has an eval of its own, for Black, who refutes. It is between `low` and `high`.
// Only the first few moves of `movesOf` are considered.
function worldOf(seed, low, high, movesOf = legal) {
  const evalOf = key => Math.round(low + (high - low) * randomFrom(`${seed} ${key}`)())
  const valueOf = key => (turnOf(key) === 'b' ? 1 : -1) * evalOf(key)
  const graded = key => movesOf(key).slice(0, 4).map(uci => ({ uci, cp: -valueOf(applyUci(key, uci).key) })).sort((a, b) => b.cp - a.cp)
  const judge = async (key, uci) => {
    const cp = graded(key).find(m => m.uci === uci).cp
    const [best] = graded(key)
    return { cp, best: best.cp, bestUci: best.uci }
  }
  return {
    graded, judge, confirm: judge, lines: async key => graded(key), best: async key => valueOf(key), isStable: async () => false,
    hint: async moves => (moves.length % 4 === 1 ? 'hint' : null),
  }
}

const refutationIn = async (analyst, moves = ['g2g4']) => {
  const line = new Line({ moves })
  const refutation = new Refutation({ analyst, advantage: 150, helper: 1300, line, best: 0, cp: -400 })
  await refutation.look()
  return { line, refutation }
}
const stateOf = ({ line, refutation: { evals, held, hint, isSunk, done } }) => ({ key: line.key, evals, held, hint, isSunk, done })

test('wherever the trainee goes in a refutation, all is as if they had come there at once', async () => {
  const seen = { back: 0, forward: 0, replaced: 0, sunk: 0 }
  for (let seed = 1; seed <= 40; seed++) {
    const analyst = worldOf(seed, 100, 500)
    const random = seeded(seed * 7919)
    const wanderer = await refutationIn(analyst)
    const { line, refutation } = wanderer
    let tried = []
    for (let i = 0; i < 25 && !refutation.done; i++) {
      const direction = refutation.isSunk ? -1 : random() < 0.6 ? 0 : random() < 0.6 ? -1 : 1
      const { held } = refutation
      if (direction) {
        const may = refutation.mayStep(direction)
        assert.equal(may, direction < 0 ? held > 0 : held < tried.length)
        refutation.step(direction)
        assert.equal(refutation.held, held + (may ? direction : 0))
        if (may) seen[direction < 0 ? 'back' : 'forward']++
      } else {
        const moves = analyst.graded(line.key)
        const { uci } = moves[Math.floor(random() * moves.length)]
        if (await refutation.play(uci) === 'slip') continue
        if (held < tried.length) seen.replaced++
        tried = [...tried.slice(0, held), uci]
        if (!refutation.done) await refutation.reply()
        if (refutation.isSunk) seen.sunk++
      }
      const direct = await refutationIn(analyst)
      for (const uci of tried.slice(0, refutation.held)) {
        await direct.refutation.play(uci)
        if (!direct.refutation.done) await direct.refutation.reply()
      }
      assert.deepEqual(stateOf(wanderer), stateOf(direct), `seed ${seed}, step ${i}`)
    }
  }
  assert.ok(Object.values(seen).every(count => count > 10), JSON.stringify(seen))
})

// The line with the best answer to its last move, if that is Black's.
async function answered(analyst, { key, history }) {
  if (turnOf(key) === 'b' || boardAt(key).isGameOver()) return history
  const [{ uci }] = await analyst.lines(key)
  return [...history, { from: key, uci, ...applyUci(key, uci) }]
}
const evalAfterAnswer = async (analyst, line) => {
  const { key } = (await answered(analyst, line)).at(-1)
  return (turnOf(key) === 'b' ? 1 : -1) * await analyst.best(key)
}

test('when the edge sinks, the mistake stands refuted only if better moves would not have kept it', async () => {
  const seen = { sunk: 0, refuted: 0 }
  for (let seed = 1; seed <= 200; seed++) for (const isPerfect of [true, false]) {
    const analyst = worldOf(seed, 100, 400)
    const { line, refutation } = await refutationIn(analyst)
    let wasted = 0
    while (!refutation.done && !refutation.isSunk) {
      const moves = analyst.graded(line.key).filter(({ cp }, i) => !i || cp >= refutation.hold)
      const { uci, cp } = isPerfect ? moves[0] : moves.at(-1)
      wasted += winPercent(moves[0].cp) - winPercent(cp)
      const result = await refutation.play(uci)
      assert.equal(result, refutation.done ? 'refuted' : 'good')
      if (!refutation.done) assert.equal(await refutation.reply(), refutation.isSunk ? 'sunk' : refutation.done ? 'refuted' : 'good')
    }
    const now = await evalAfterAnswer(analyst, line)
    const isExplained = winPercent(now) + wasted >= winPercent(refutation.hold)
    assert.equal(refutation.isSunk, now < refutation.hold && isExplained, `seed ${seed}`)
    if (isPerfect) assert.ok(refutation.done, 'nobody who plays the best moves has to go back')
    if (now < refutation.hold) seen[refutation.isSunk ? 'sunk' : 'refuted']++
  }
  assert.ok(seen.sunk > 10 && seen.refuted > 10, JSON.stringify(seen))
})

const WORTH = { p: 1, n: 3, b: 3, r: 5, q: 9 }
const capturesFirst = key => boardAt(key).moves({ verbose: true })
  .sort((a, b) => (WORTH[b.captured] ?? 0) - (WORTH[a.captured] ?? 0)).map(m => m.lan)

// What Black has won since the start, less what White has.
const wonBy = history => history.reduce((sum, { from, uci }) => {
  const { captured, color } = boardAt(from).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
  return sum + (color === 'b' ? 1 : -1) * (WORTH[captured] ?? 0)
}, 0)

test('a refutation that holds ends with the move that wins two pawns or more for good, but not with the first', async () => {
  const seen = { won: 0, long: 0, early: 0 }
  const hangsBishop = ['e2e4', 'd7d6', 'f1a6']
  for (let seed = 1; seed <= 30; seed++) for (const moves of [['g2g4'], hangsBishop]) {
    const analyst = worldOf(seed, 160, 500, capturesFirst)
    const random = seeded(seed * 7919)
    const { line, refutation } = await refutationIn(analyst, moves)
    while (!refutation.done) {
      const moves = analyst.graded(line.key)
      await refutation.play(moves[Math.floor(random() * moves.length)].uci)
      if (boardAt(line.key).isGameOver()) break
      const { held } = refutation
      const hasWon = wonBy(await answered(analyst, line)) >= 2
      if (!refutation.done) await refutation.reply()
      if (line.isOver) break
      assert.equal(refutation.done, held >= RECOVERY_MOVES || (held >= 2 && hasWon), `seed ${seed}, move ${held}`)
      if (refutation.done) assert.equal(turnOf(line.key), 'w', 'it ends with the move that proves it, not with the answer')
      if (hasWon && held < 2) seen.early++
      if (refutation.done) seen[hasWon ? 'won' : 'long']++
    }
  }
  assert.ok(Object.values(seen).every(count => count > 3), JSON.stringify(seen))
})
