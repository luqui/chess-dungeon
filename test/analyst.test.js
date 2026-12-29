// Runs the rules against the engine that ships with the page.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Analyst } from '../analyst.js'
import { humanStyle, opponent, pickWeighted } from '../opponent.js'
import { Game } from '../game.js'
import { endangers, givesAway } from '../judgement.js'
import { Book, boardAt, winPercent } from '../book.js'
import { spawnEngine } from '../build/engine.mjs'
import { at, maia, makeBook, seeded } from './fixture.js'

const enginePath = fileURLToPath(new URL('../vendor/stockfish/stockfish-19-lite-single.js', import.meta.url))
const book = new Book(JSON.parse(readFileSync(new URL('../book.json', import.meta.url))))

// A trainee who errs often: the chance of a move falls with the score it gives up.
const sloppiness = loss => (1 + loss / 8) ** -2

// The last move leaves a knight hanging.
const hanging = 'e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f3 f6e4 d1e2 d8e7 d2d3 e4f6 b1c3 e7e2 f1e2 d6d5 c1g5 f8e7 g5f6 e7f6 c3d5 f6d8 '
  + 'e1g1 e8g8 f1e1 f8e8 d5f4 c7c6 c2c3 d8c7 f4h5 b8d7 a1d1 c7e5 h5g3 e5f4 g3e4 f4c7 c3c4 a7a6 b2b4 b7b5 c4c5 c8b7 d3d4'

async function withEngine(run) {
  const engine = spawnEngine(process.execPath, [enginePath])
  try { await run(engine) } finally { engine.quit() }
}

test('an advantage is stable only when nothing is happening', () => withEngine(async engine => {
  const analyst = new Analyst(book, engine)
  const cases = {
    'a rook up in a quiet ending': ['6k1/5ppp/8/8/8/8/5PPP/R5K1 w - -', true],
    'a rook up, but facing mate in one': ['3r2k1/5ppp/8/8/8/8/RR3PPP/6K1 w - -', false],
    'a queen up, but it hangs': ['6k1/5ppp/8/3p4/4Q3/8/5PPP/6K1 w - -', false],
    'level': ['6k1/5ppp/8/8/8/8/5PPP/6K1 w - -', false],
    'in check': ['4r1k1/5ppp/8/8/8/8/3Q1PPP/4K3 w - -', false],
  }
  for (const [name, [key, stable]] of Object.entries(cases)) {
    assert.equal(await analyst.isStable(key, 200), stable, name)
  }
}))

test('the chance of a slip is how often people play moves that do not hold, other than book moves', () => withEngine(async engine => {
  const analyst = new Analyst(book, engine, { nodes: 20000, predict: async (rating, moves) => (rating === 1100 ? maia(rating, moves) : { a2a3: 1 }) })
  const slips = async line => {
    const best = await analyst.best(at(...line))
    return analyst.slips(line, cp => !givesAway(winPercent(best), cp, 150), 1100)
  }
  const pinned = 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 e1g1 f8c5 b1c3 a7a6 b2b4 c5a7 a1b1 d7d6 d2d3 c8g4 c1g5 c6d4'.split(' ')
  assert.ok(await slips(pinned) > 0.15, 'the obvious moves lose, though several others do not')
  assert.ok(await slips(['e2e4', 'e7e5']) < 0.02)
  const line = ['e2e4', 'e7e5']
  const chances = await maia(1100, line)
  const theory = book.theory(at(...line)).map(m => m.uci)
  const outside = Object.keys(chances).filter(uci => !theory.includes(uci)).reduce((sum, uci) => sum + chances[uci], 0)
  const all = await analyst.slips(line, () => false, 1100)
  assert.equal(await analyst.slips(line, () => false, 1800), 1, 'others play other moves')
  assert.ok(all <= outside + 1e-6 && all >= outside - 0.03, `${all} of ${outside}`)
}))

test('one search outside the book tells the value of a place, its danger and what its moves merit', async () => {
  const line = ['a2a4', 'h7h5', 'a4a5']
  const cps = Object.fromEntries(boardAt(at(...line)).moves({ verbose: true }).map(({ lan }, i) => [lan, 40 - 10 * i]))
  const searches = []
  const engine = { grade: async (key, options) => { searches.push(options); return cps } }
  const predict = async () => ({ [Object.keys(cps)[0]]: 0.6, [Object.keys(cps)[3]]: 0.4 })
  const analyst = new Analyst(book, engine, { predict })
  assert.equal(await analyst.slips(line, (cp, best) => cp === best, 1100), 0.4)
  assert.equal(await analyst.best(at(...line)), 40)
  await analyst.grades(line, 1100, 150)
  assert.equal(searches.length, 1)
})

test('people often miss a trap that they could spring, but it does not endanger them', () => withEngine(async engine => {
  const analyst = new Analyst(book, engine, { nodes: 20000, predict: maia })
  const risks = async moves => {
    const line = moves.split(' ')
    const best = await analyst.best(at(...line))
    return Promise.all([cp => givesAway(winPercent(best), cp, 150), cp => endangers(best, cp, 150)].map(isBad => analyst.slips(line, cp => !isBad(cp), 1100)))
  }
  const [missed, endangered] = await risks('e2e4 e7e5 g1f3 d7d6 f1c4 c8g4 b1c3 g7g6')
  assert.ok(missed > 0.15 && endangered < 0.05, `${missed}, ${endangered}`)
  const [, attacked] = await risks('e2e4 e7e5 d1h5 b8c6 f1c4 g8f6')
  assert.ok(attacked > 0.15, `the queen hangs, though there is a mate: ${attacked}`)
}))

test('merit tells how good a move is, and how hard to find', () => withEngine(async engine => {
  const analyst = new Analyst(book, engine, { predict: maia })
  const merit = (line, uci, rating = 1100) => analyst.grades(line.split(' '), rating, 150).then(({ merits }) => merits[uci] ?? 0)
  const scholar = 'e2e4 e7e5 d1h5 b8c6 f1c4 g8f6'
  const recapture = 'e2e4 d7d5 e4d5 g8f6 d2d4 f6d5 c2c4 d5b6 g1f3 c8g4 f1e2 g4f3'
  assert.deepEqual([await merit(hanging, 'e8e4', 1600), await merit(hanging, 'a6a5', 1600)], [2, 0], 'most players miss this knight')
  assert.deepEqual([await merit(scholar, 'h5f7', 1800), await merit(scholar, 'h5e5', 1800)], [0, 0], 'most of these see this mate')
  assert.deepEqual([await merit(recapture, 'e2f3'), await merit(recapture, 'a2a3')], [0, 0], 'nor is it hard to take back')
  // The pin on the knight is not real, but few see that.
  const legal = 'e2e4 e7e5 g1f3 d7d6 f1c4 c8g4 b1c3 g7g6'
  const chances = await maia(1100, legal.split(' '))
  assert.ok(chances.f3e5 < 0.1, `${chances.f3e5}`)
  assert.equal(await merit(legal, 'f3e5'), 3)
}))

test('a hint is the best move where most players would miss all that hold, and only there', () => withEngine(async engine => {
  const analyst = new Analyst(book, engine, { predict: maia })
  const hint = (line, hold, rating = 1100) => analyst.hint(line.split(' '), hold, rating)
  const legal = 'e2e4 e7e5 g1f3 d7d6 f1c4 c8g4 b1c3 g7g6'
  const reached = await analyst.best(at(...legal.split(' ')))
  assert.equal(await hint(legal, reached - 20), 'f3e5')
  assert.equal(await hint(legal, -500), null, 'almost any move holds')
  assert.equal(await hint(legal, reached + 1), null, 'there is nothing to find')
  assert.equal(await hint('e2e4 e7e5 d1h5 b8c6 f1c4 g8f6', 1000), null, 'most players see this mate')
  assert.equal(await hint(hanging, 80, 1600), 'e8e4')
}))

test('a hint that is asked for again needs no more searches', async () => {
  let searches = 0
  const engine = { grade: async (key, { only = [] }) => { searches++; return { ...Object.fromEntries(only.map(uci => [uci, 0])), d7d5: 300 } } }
  const analyst = new Analyst(makeBook({}), engine, { predict: async () => ({ a7a6: 0.9, d7d5: 0.1 }) })
  const ask = () => analyst.hint(['g2g4'], 150, 1100)
  assert.equal(await ask(), 'd7d5')
  const before = searches
  assert.equal(await ask(), 'd7d5')
  assert.equal(searches, before)
})

test('book moves earn one elo at most, and better moves that the book leaves out earn all of theirs', async () => {
  const next = {}
  const book = makeBook({
    e2e4: { cp: 30, games: 9, next }, d2d4: { cp: 10, games: 9, next }, g2g4: { cp: -100, games: 9, next }, b1c3: { cp: 30 },
  })
  const merits = chances => {
    const analyst = new Analyst(book, null, { predict: async () => chances })
    return Promise.all(['e2e4', 'd2d4', 'g2g4', 'b1c3'].map(uci => analyst.grades([], 1100, 150).then(({ merits }) => merits[uci] ?? 0)))
  }
  assert.deepEqual(await merits({ e2e4: 0.3, d2d4: 0.7 }), [1, 0, 0, 2])
  assert.deepEqual(await merits({ e2e4: 0.05, g2g4: 0.95 }), [1, 1, 0, 3])
})

test('a move is worth what the position after it is worth, so mistakes show before the reply', () => withEngine(async engine => {
  const analyst = new Analyst(book, engine, { nodes: 20000 })
  const lines = [['e2e4', 'f7f6'], ['e2e4', 'e7e5', 'd1h5', 'g7g6'], ['f2f3', 'e7e5', 'g2g4', 'd8h4'], ['a2a4', 'h7h5', 'a4a5']]
  for (const line of lines) {
    const [before, after] = [at(...line.slice(0, -1)), at(...line)]
    const { cp, isTheory } = await analyst.judge(before, line.at(-1))
    assert.equal(cp, -(await analyst.best(after)), line.join(' '))
    assert.equal(isTheory, book.theory(before).some(m => m.uci === line.at(-1)))
  }
}))

test('whole games keep their promises, whatever the trainee plays', { timeout: 100000 }, async () => {
  const seeds = Array.from({ length: 24 }, (_, i) => i + 1)
  const seen = new Set()
  const human = opponent(humanStyle(book, moves => maia(1500, moves)))
  await Promise.all(Array.from({ length: 4 }, () => withEngine(async engine => {
    for (let seed; (seed = seeds.shift());) {
      const random = seeded(seed * 7919)
      const analyst = new Analyst(book, engine, { nodes: 3000, predict: maia })
      const game = new Game({ analyst, opponent: human, color: 'wb'[seed % 2], advantage: 200, helper: 1500, forgiving: seed % 4 < 2, random })
      let mistakeAt = null
      let shown = null
      game.onMove = () => { shown = game.key }
      for (let ply = 0; !game.outcome; ply++) {
        const context = `seed ${seed}, ply ${ply}, ${game.key}`
        assert.ok(ply < 600, context)
        const before = game.key
        let result
        const { review } = game
        if (review) {
          // Mostly improve the loosest move, and sometimes guess.
          const worst = review.moves.reduce((a, b) => (b.loss > a.loss ? b : a))
          while (game.reviewed !== worst) game.step(-1)
          const lines = await analyst.lines(game.key)
          result = await game.play(lines[random() < 0.7 ? 0 : lines.length - 1].uci)
          if (result === 'repaired') assert.equal(game.history.length, worst.at + 1, context)
          if (result === 'same') result = await game.play(lines.find(m => m.uci !== worst.uci)?.uci ?? worst.uci)
          if (result === 'same') break
        } else if (game.recovery?.isSunk) {
          assert.ok(!game.myTurn && !game.theirTurn, context)
          game.step(-1)
          assert.ok(game.myTurn, context)
        } else if (game.recovery?.hint) {
          result = await game.play(game.recovery.hint)
          assert.notEqual(result, 'over', `${context}: a hint can be trusted`)
          seen.add('hint')
        } else if (game.myTurn) {
          const lines = await analyst.lines(game.key)
          const loss = m => winPercent(lines[0].cp) - winPercent(m.cp)
          result = await game.play(pickWeighted(lines, m => sloppiness(loss(m)), random).uci)
          if (result === 'mistake') mistakeAt = before
        } else {
          result = await game.reply()
          if (result === 'mistake') mistakeAt = game.history.at(-1).from
        }
        if (result === 'slide') assert.ok(game.review.moves.length > 1 && game.myTurn, context)
        seen.add(result)
        if (result === 'mistake' && game.forgiving) assert.equal(game.recovery.hint, null, context)
        if (result === 'mistake') assert.ok(game.recovery && game.myTurn && shown === game.key, context)
        if (result === 'refuted') {
          assert.ok(game.paused && !game.myTurn, context)
          game.goBack()
          assert.deepEqual([game.key, game.side], [mistakeAt, game.color], context)
        }
        assert.equal(result === 'over', !!game.outcome, context)
      }
      if (game.outcome.result === 'lost') assert.ok(game.recovery || game.review || boardAt(game.key).isGameOver(), `seed ${seed}: lost without an error`)
      if (game.outcome) seen.add(game.outcome.result)
    }
  })))
  for (const result of ['good', 'mistake', 'refuted', 'slide', 'repaired', 'won', 'lost', 'hint']) assert.ok(seen.has(result), result)
})
