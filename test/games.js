// A worker that goes on whole trips by the seeds that it is sent, one by one, against the engine that ships with the page. It answers
// each with what was `seen` on it, and tells where it `stands` at every ply.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { parentPort } from 'node:worker_threads'
import { Analyst } from '../analyst.js'
import { boardAt, winPercent } from '../book.js'
import { spawnEngine } from '../build/engine.mjs'
import { Dungeon } from '../dungeon.js'
import { Expedition } from '../expedition.js'
import { ADVANTAGE } from '../judgement.js'
import { opponent, pickWeighted } from '../opponent.js'
import { Quest } from '../quest.js'
import { maia, memoryStorage, seeded } from './fixture.js'
import { book } from './walker.js'

const engine = parentPort && spawnEngine(process.execPath, [fileURLToPath(new URL('../vendor/stockfish/stockfish-19-lite-single.js', import.meta.url))])

// Trainees err: the chance of a move falls with the score it gives up, slowly for most of them, and more so in a battle.
const weightOf = (loss, isCareful, isBattle) => (1 + loss / 8) ** (isCareful ? -12 : isBattle ? -1 : -2)

// How likely a trainee is to turn back at each place, and how deep they go before they surely do.
const TURNS = 0.06
const DEEPEST = 24

async function play(seed) {
  const seen = new Set()
  const random = seeded(seed * 7919)
  const analyst = new Analyst(book, engine, { nodes: 10000, predict: maia })
  const color = 'wb'[seed % 2]
  const dungeon = new Dungeon(new Quest(memoryStorage()), color, maia)
  let shown = null
  const trip = new Expedition({ analyst, dungeon, opponent: opponent(dungeon.style), color, advantage: ADVANTAGE, ahead: 200, forgiving: seed % 4 < 2, random, onMove: () => { shown = trip.key } })
  let mistakeAt = null
  let isGoingHome = false
  const isCareful = seed % 3 === 0
  await trip.arrive()
  for (let turn = 0; !trip.outcome; turn++) {
    const context = `seed ${seed}, turn ${turn}, ${trip.key}`
    parentPort.postMessage({ stands: context })
    assert.ok(turn < 600, context)
    const { key: before, hearts } = trip
    isGoingHome ||= (!isCareful && random() < TURNS) || trip.history.length > DEEPEST
    let result
    if (trip.recovery?.isSunk) {
      assert.ok(!trip.myTurn && !trip.theirTurn, context)
      trip.step(-1)
      assert.ok(trip.myTurn, context)
    } else if (trip.recovery?.hint) {
      result = await trip.play(trip.recovery.hint)
      assert.notEqual(result, 'slip', `${context}: a hint can be trusted`)
      seen.add('hint')
    } else if (trip.free && trip.footing?.portal) {
      result = await trip.takePortal()
      seen.add('portal')
    } else if (trip.free && isGoingHome) {
      result = await trip.back()
    } else if (trip.myTurn) {
      const lines = await analyst.lines(trip.key)
      const loss = m => winPercent(lines[0].cp) - winPercent(m.cp)
      result = await trip.play(pickWeighted(lines, m => weightOf(loss(m), isCareful, !!trip.recovery), random).uci)
    } else {
      result = await trip.reply()
    }
    seen.add(result)
    if (result === 'mistake') {
      mistakeAt = before
      assert.ok(trip.recovery && trip.myTurn && shown === trip.key, context)
      if (trip.forgiving) assert.equal(trip.recovery.hint, null, context)
    }
    if (result === 'refuted') {
      assert.ok(trip.paused && !trip.myTurn, context)
      await trip.goBack()
      assert.deepEqual([trip.key, trip.side], [mistakeAt, color], context)
    }
    assert.equal(result === 'over', !!trip.outcome, context)
    if (!trip.outcome) assert.equal(trip.hearts, hearts - (['mistake', 'slip', 'sunk'].includes(result) ? 1 : 0), context)
    if (trip.outcome?.result === 'died') assert.ok(hearts === 1 || boardAt(trip.key).isGameOver(), `${context}: died without a cause`)
  }
  return seen.add(trip.outcome.result)
}

parentPort?.on('message', async seed => {
  if (seed === null) {
    engine.quit()
    return parentPort.close()
  }
  parentPort.postMessage({ seen: await play(seed) })
})
