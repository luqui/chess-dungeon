import test from 'node:test'
import assert from 'node:assert/strict'
import { Game } from '../game.js'
import { givesAway } from '../judgement.js'
import { RECOVERY_MOVES } from '../refutation.js'
import { START, winPercent } from '../book.js'
import { at } from './fixture.js'

// An analyst with a script: evals by move played, a fixed best move, and
// chosen answers about stability. Unscripted moves and positions are level.
function scripted({ evals = {}, theory = [], best = {}, stable = () => false, engine = [], refutation, hint = null }) {
  const bestAt = key => best[key] ?? 0
  const answers = {}
  const judge = async (key, uci) => {
    const cp = evals[uci] ?? bestAt(key)
    return { cp, best: Math.max(cp, bestAt(key)), bestUci: refutation, isTheory: theory.includes(uci) }
  }
  return {
    judge, confirm: judge,
    compare: async (key, ucis) => ucis.map(uci => ({ uci, cp: evals[uci] ?? bestAt(key) })).sort((a, b) => b.cp - a.cp),
    best: async key => bestAt(key),
    isStable: async (key, cp) => stable(key, cp),
    lines: async key => [{ uci: answers[key] ??= engine.shift() }],
    hint: async () => hint,
  }
}
const start = ({ replies = [], forgiving, ...script }) =>
  new Game({ analyst: scripted(script), opponent: async () => replies.shift(), color: 'w', advantage: 200, forgiving })

test('a mistake gives away the set amount since the high point', () => {
  const from = cp => winPercent(cp)
  assert.equal(givesAway(from(0), -200, 200), true)
  assert.equal(givesAway(from(0), -190, 200), false)
  assert.equal(givesAway(from(60), 0, 100), false, 'less than the set amount')
  assert.equal(givesAway(from(-90), -110, 100), false, 'crossing no line matters')
  assert.equal(givesAway(from(900), 700, 100), false, 'still winning')
  assert.equal(givesAway(from(900), 250, 200), false, 'still a big advantage')
  assert.equal(givesAway(from(300), 0, 200), true)
})

test('an advantage wins only once it is stable', async () => {
  const [messy, clear] = [at('e2e4', 'f7f6'), at('e2e4', 'f7f6', 'd2d4', 'a7a6')]
  const game = start({ replies: ['f7f6', 'a7a6'], best: { [messy]: 300, [clear]: 300 }, stable: key => key === clear })
  await game.play('e2e4')
  assert.equal(await game.reply(), 'good')
  await game.play('d2d4')
  assert.equal(await game.reply(), 'over')
  assert.deepEqual([game.outcome.result, game.outcome.cp], ['won', 300])
})

test('refuting your own mistake, for more than one move, returns you to where you made it', async () => {
  const game = start({ evals: { g2g4: -250 }, engine: ['a2a3', 'b2b3'], stable: () => true })
  game.analyst.best = async () => 250
  assert.equal(await game.play('g2g4'), 'mistake')
  assert.deepEqual([game.side, game.myTurn], ['b', true])
  assert.equal(await game.play('d7d5'), 'good')
  assert.equal(await game.reply(), 'good', 'one move could be luck')
  assert.equal(await game.play('e7e5'), 'refuted')
  assert.equal(game.recovery.evals.length, 4, 'the eval is known at every step')
  assert.deepEqual([game.key, game.side, game.paused, game.myTurn],
    [at('g2g4', 'd7d5', 'a2a3', 'e7e5'), 'b', true, false], 'the refutation stays on the board')
  game.goBack()
  assert.deepEqual([game.key, game.side, game.myTurn, game.recovery], [START, 'w', true, null])
  assert.deepEqual(game.refuted, { uci: 'g2g4', san: 'g4' })
  await game.play('e2e4')
  assert.equal(game.refuted, null, 'forgotten once the game moves on')
})

test('a mistake comes with a hint if its refutation is hard to find', async () => {
  const game = start({ evals: { g2g4: -250 }, hint: 'd7d5' })
  assert.equal(await game.play('g2g4'), 'mistake')
  assert.equal(game.recovery.hint, 'd7d5')
})

test('a mistake that is hard to punish is forgiven if the trainee wants that, and not held against later moves', async () => {
  const exposed = at('g2g4', 'd7d5')
  for (const [when, script] of Object.entries({
    'at once': { evals: { g2g4: -250 } },
    'by the reply': {},
  })) {
    const level = { [exposed]: -250, [at('g2g4', 'd7d5', 'a2a3', 'a7a6')]: -250 }
    const begin = more => start({ replies: ['d7d5', 'a7a6'], best: level, ...script, ...more })
    const isMistake = async game => [await game.play('g2g4'), game.recovery ? null : await game.reply()].includes('mistake')
    assert.equal(await isMistake(begin({ hint: 'd7d5' })), true, when)
    assert.equal(await isMistake(begin({ forgiving: true })), true, when)
    const game = begin({ hint: 'd7d5', forgiving: true })
    assert.equal(await isMistake(game), false, when)
    assert.deepEqual([game.key, game.myTurn], [exposed, true], when)
    assert.equal(await game.play('a2a3'), 'good', when)
    assert.equal(await game.reply(), 'good', when)
  }
})

test('failing to refute your own mistake loses, and shows the refutation', async () => {
  const game = start({ evals: { g2g4: -250, a7a6: 50 }, best: { [at('g2g4')]: 250 }, refutation: 'd7d5' })
  await game.play('g2g4')
  assert.equal(await game.play('a7a6'), 'over')
  assert.equal(game.outcome.result, 'lost')
  assert.deepEqual(game.outcome.lesson, { played: { uci: 'a7a6', san: 'a6', cp: 50 }, better: { uci: 'd7d5', san: 'd5', cp: 250 } })
  assert.equal(game.key, at('g2g4'), 'the board shows the position the lesson is about')
  assert.equal(game.record.toPgn(), '1. g4 a6 (1... d5)')
})

test('a refutation held long enough counts even if the position never settles', async () => {
  const shuffle = ['g8f6', 'b8c6', 'a7a6', 'b7b6', 'c8b7', 'e7e6']
  assert.equal(shuffle.length, RECOVERY_MOVES)
  const game = start({ evals: { g2g4: -250 }, engine: ['a2a3', 'b2b3', 'c2c3', 'd2d3', 'e2e3', 'f2f3'] })
  game.analyst.best = async () => 250
  await game.play('g2g4')
  const results = []
  for (const uci of shuffle) {
    results.push(await game.play(uci))
    if (!game.paused) assert.equal(await game.reply(), 'good')
  }
  assert.deepEqual(results, [...Array(RECOVERY_MOVES - 1).fill('good'), 'refuted'])
})

test('a reply that exposes the last move as a mistake is never shown, since it gives the refutation away', async () => {
  const exposed = at('e2e4', 'e7e5')
  const game = start({ replies: ['e7e5'], best: { [exposed]: -300 } })
  const shown = []
  game.onMove = () => shown.push(game.key)
  await game.play('e2e4')
  assert.equal(await game.reply(), 'mistake')
  assert.deepEqual([game.key, game.side, game.myTurn], [at('e2e4'), 'b', true])
  assert.deepEqual(shown, [at('e2e4')])
})

// White drifts from level to -2.2 over three moves, none of which loses it alone.
const slideScript = {
  evals: { a2a3: -80, b2b3: -150, c2c3: -220, d2d4: 0 },
  replies: ['a7a6', 'b7b6', 'e7e5'],
  best: { [at('a2a3', 'a7a6')]: -80, [at('a2a3', 'a7a6', 'b2b3', 'b7b6')]: -150 },
  refutation: 'd2d4',
}
async function slide(options = {}, moreReplies = []) {
  const game = start({ ...slideScript, ...options, replies: [...slideScript.replies, ...moreReplies] })
  await game.play('a2a3'); await game.reply()
  await game.play('b2b3'); await game.reply()
  assert.equal(await game.play('c2c3'), 'slide')
  return game
}

test('a slow slide lets you step back through your moves since the high point', async () => {
  const game = await slide()
  assert.deepEqual(game.review.moves.map(m => m.san), ['a3', 'b3', 'c3'])
  assert.deepEqual([game.review.highCp, game.review.cp], [0, -220])
  assert.equal(game.key, at('a2a3', 'a7a6', 'b2b3', 'b7b6'))
  for (let i = 0; i < 5; i++) game.step(-1)
  assert.deepEqual([game.key, game.myTurn, game.side], [START, true, 'w'])
  game.step(1)
  assert.equal(game.key, at('a2a3', 'a7a6'))
})

test('improving any loose move continues the game from there, with a new high point', async () => {
  const game = await slide()
  game.step(-1)
  assert.equal(await game.play('b2b3'), 'same', 'the move already played is not a guess')
  assert.equal(await game.play('d2d4'), 'repaired')
  assert.deepEqual([game.key, game.review, game.myTurn], [at('a2a3', 'a7a6', 'd2d4'), null, false])
  assert.equal(await game.reply(), 'good')
  assert.equal(game.record.toPgn(), '1. a3 a6 2. d4 (2. b3 b6 3. c3) 2... e5')
})

test('failing to improve a slide loses, and names the loosest move', async () => {
  const failed = await slide()
  failed.analyst.compare = async (key, ucis) => ucis.map(uci => ({ uci, cp: -220 }))
  failed.analyst.lines = async () => [{ uci: 'd2d4', cp: 0 }]
  assert.equal(await failed.play('h2h3'), 'over')
  const { result, lesson } = failed.outcome
  assert.deepEqual([result, lesson.played.san, lesson.better.san], ['lost', 'a3', 'd4'])
  assert.equal(failed.key, START, 'the board shows the position the lesson is about')
  assert.equal(failed.record.toPgn(), '1. a3 (1. d4) 1... a6 2. b3 b6 3. c3 (3. h3)')
})

test('being mated blames the last move of the trainee, not the mate', async () => {
  const game = start({
    replies: ['e7e5', 'd8h4'], evals: { f2f3: -900, g2g4: -950 }, best: { [START]: -900, [at('f2f3', 'e7e5')]: -900 },
  })
  game.analyst.best = async () => -900
  await game.play('f2f3'); await game.reply()
  await game.play('g2g4')
  assert.equal(await game.reply(), 'over')
  assert.deepEqual([game.error.san, game.soundHistory.map(h => h.san)], ['g4', ['f3', 'e5']])
})

test('a book move is never a mistake, nor part of a slide, however bad', async () => {
  const after = at('g2g4', 'e7e5')
  const later = { [after]: -250, [at('g2g4', 'e7e5', 'a2a3', 'a7a6')]: -300 }
  const game = start({ evals: { g2g4: -250, a2a3: -300, f2f3: -900 }, theory: ['g2g4'], best: later, replies: ['e7e5', 'a7a6'] })
  assert.equal(await game.play('g2g4'), 'good')
  assert.equal(await game.reply(), 'good')
  assert.equal(await game.play('a2a3'), 'good', 'what the book gave away does not add to it')
  assert.equal(await game.reply(), 'good')
  assert.equal(await game.play('f2f3'), 'mistake')
})
