// A worker that plays whole games by the seeds that it is sent, one by one, against the engine that ships with the page. It answers
// each with what was `seen` in it, and tells where it `stands` at every ply.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { parentPort } from 'node:worker_threads'
import { Analyst } from '../analyst.js'
import { boardAt, winPercent } from '../book.js'
import { spawnEngine } from '../build/engine.mjs'
import { Game } from '../game.js'
import { humanStyle, opponent, pickWeighted } from '../opponent.js'
import { maia, seeded } from './fixture.js'
import { book } from './walker.js'

const engine = parentPort && spawnEngine(process.execPath, [fileURLToPath(new URL('../vendor/stockfish/stockfish-19-lite-single.js', import.meta.url))])
const human = opponent(humanStyle(book, moves => maia(1500, moves)))

// A trainee who errs often: the chance of a move falls with the score it gives up.
const sloppiness = loss => (1 + loss / 8) ** -2

async function play(seed) {
  const seen = new Set()
  const random = seeded(seed * 7919)
  const analyst = new Analyst(book, engine, { nodes: 3000, predict: maia })
  const game = new Game({ analyst, opponent: human, color: 'wb'[seed % 2], advantage: 200, helper: 1500, forgiving: seed % 4 < 2, random })
  let mistakeAt = null
  let shown = null
  game.onMove = () => { shown = game.key }
  for (let ply = 0; !game.outcome; ply++) {
    const context = `seed ${seed}, ply ${ply}, ${game.key}`
    parentPort.postMessage({ stands: context })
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
  if (game.outcome?.result === 'lost') assert.ok(game.recovery || game.review || boardAt(game.key).isGameOver(), `seed ${seed}: lost without an error`)
  if (game.outcome) seen.add(game.outcome.result)
  return seen
}

parentPort?.on('message', async seed => {
  if (seed === null) {
    engine.quit()
    return parentPort.close()
  }
  parentPort.postMessage({ seen: await play(seed) })
})
