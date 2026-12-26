import { BORDER_TYPE, Chessboard, INPUT_EVENT_TYPE } from './vendor/cm-chessboard/src/Chessboard.js'
import { ARROW_TYPE, Arrows } from './vendor/cm-chessboard/src/extensions/arrows/Arrows.js'
import { MARKER_TYPE, Markers } from './vendor/cm-chessboard/src/extensions/markers/Markers.js'
import { PromotionDialog } from './vendor/cm-chessboard/src/extensions/promotion-dialog/PromotionDialog.js'
import { Analyst } from './analyst.js'
import { Book, START, applyUci, boardAt, turnOf } from './book.js'
import { Atlas } from './atlas.js'
import { Dungeon, GOAL, LIVES, RELIGHT_MOVES, clearanceOf } from './dungeon.js'
import { describeClearance, describeResult, drawDungeon, percent } from './dungeonview.js'
import { Engine, MATE_CP } from './engine.js'
import { Explorer } from './explorer.js'
import { Game, RECOVERY_MOVES, goodOptions } from './game.js'
import { levelInfo } from './levels.js'
import { MapView } from './mapview.js'
import { RATINGS, loadMaia } from './maia.js'
import { humanStyle, opponent, perfectStyle } from './opponent.js'
import { analysisUrl } from './record.js'
import { layoutTree } from './treelayout.js'
import { drawTree } from './treeview.js'

const REPLY_DELAY_MS = 250
const STOCKFISH = 'Stockfish'
const SETTINGS_KEY = 'openings-settings'

const $ = id => document.getElementById(id)
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const plural = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`
const colorName = color => (color === 'w' ? 'White' : 'Black')
const pawns = cp =>
  Math.abs(cp) >= MATE_CP ? (cp > 0 ? 'Mate' : '−Mate')
  : `${Math.round(cp / 10) < 0 ? '−' : '+'}${(Math.abs(cp) / 100).toFixed(1)}`

function startEngine() {
  const worker = new Worker('vendor/stockfish/stockfish-19-lite-single.js')
  const engine = new Engine(line => worker.postMessage(line))
  worker.onmessage = ({ data }) => String(data).split('\n').forEach(line => engine.receive(line))
  worker.onerror = e => engine.fail(new Error(e.message || 'the engine could not load'))
  return engine
}

const maias = new Map()
function maiaRated(rating) {
  if (!maias.has(rating)) {
    const loading = fetch(`vendor/maia/maia-${rating}.pb.gz`).then(async response => {
      if (!response.ok) throw new Error('the opponent could not load')
      return loadMaia(await response.arrayBuffer())
    })
    loading.catch(() => maias.delete(rating))
    maias.set(rating, loading)
  }
  return maias.get(rating)
}

async function predict(rating, moves) {
  const maia = await maiaRated(String(rating))
  // Entering a level takes many predictions, and the page should not freeze.
  await wait(0)
  return maia(moves)
}
const styleNamed = name =>
  name === STOCKFISH ? perfectStyle(book, analyst) : humanStyle(book, moves => predict(name, moves))
const levelNamed = name => (name === STOCKFISH ? RATINGS.length : RATINGS.indexOf(Number(name))) + 1

const settings = $('settings')
settings.elements.rating.append(...[...RATINGS, STOCKFISH].map(name => new Option(name)))
const savedSettings = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}')
settings.elements.mode.value = savedSettings.mode ?? 'dungeon'
settings.elements.color.value = savedSettings.color ?? 'random'
settings.elements.rating.value = savedSettings.rating ?? '1700'
settings.elements.replay.value = savedSettings.replay ?? '0.25'
settings.elements.advantage.value = savedSettings.advantage ?? '200'

const book = new Book(await (await fetch('book.json')).json())
const analyst = new Analyst(book, startEngine())
const explorer = new Explorer(localStorage, book)
const dungeons = Object.fromEntries(['w', 'b'].map(color => [color, new Dungeon(localStorage, color, predict)]))

const board = new Chessboard($('board'), {
  position: START,
  assetsUrl: 'vendor/cm-chessboard/assets/',
  style: { borderType: BORDER_TYPE.none, pieces: { file: 'pieces/staunty.svg' }, animationDuration: 200 },
  extensions: [{ class: Markers, props: { autoMarkers: MARKER_TYPE.frame } }, { class: Arrows }, { class: PromotionDialog }],
})

const mapView = new MapView($('map'), new Atlas(book), book)

let game
// The dungeon that the game counts in, if any, its plan, and what the result did there.
let dungeon
let plan
let fate
// The level of the opponent.
let level
let recoveries
let saved
let busy = false

// The trainee's side, and the positions for the opponent to head for: when
// replaying, those that lead to a line lost before, if there is one.
function pickSide(colors, replaying) {
  const all = colors.map(side => ({ side, toward: replaying ? explorer.towardLosses(side) : new Set() }))
  const withLosses = all.filter(({ toward }) => toward.size)
  const choices = withLosses.length ? withLosses : all
  return choices[Math.floor(Math.random() * choices.length)]
}

const cleared = () => (plan ? clearanceOf(plan) : 0)
const inPeril = () => !!game && !game.outcome && !game.paused && !!game.error

async function newGame() {
  if (dungeon && inPeril()) {
    game.resign()
    await conclude(game)
  }
  const { mode, color, rating, advantage, replay } = Object.fromEntries(new FormData(settings))
  const { side, toward } = pickSide(color === 'random' ? ['w', 'b'] : [color], Math.random() < Number(replay))
  const entering = mode === 'dungeon' ? dungeons[side] : null
  if (entering !== dungeon) plan = null
  dungeon = entering
  level = dungeon ? dungeon.level.number : levelNamed(rating)
  fate = null
  recoveries = saved = 0
  const started = game = new Game({
    analyst,
    opponent: opponent(dungeon ? dungeon.style : styleNamed(rating), toward),
    color: side,
    advantage: Number(advantage),
    relight: dungeon ? RELIGHT_MOVES : 0,
    onMove: () => { if (game === started) render() },
  })
  say(`You play ${colorName(side)}.`)
  render()
  run(async () => {
    if (!dungeon) return
    const surveyed = await dungeon.plan()
    if (game === started) plan = surveyed
  })
}

// Records the result of a game.
async function conclude(current) {
  const { history, soundHistory, outcome: { result } } = current
  save(current, soundHistory, result)
  if (!dungeon) return
  const entered = dungeon
  fate = 'Surveying the dungeon…'
  if (game === current) render()
  const change = result === 'won' ? await entered.won(history)
    : result === 'lost' ? await entered.lost(soundHistory) : { event: 'drawn' }
  if (game !== current) return
  fate = describeResult(change, entered)
  const surveyed = await entered.plan()
  if (game === current) plan = surveyed
}

// Runs one trainee action, then the opponent's replies until it is the trainee's
// turn again. A new game abandons it.
async function run(action) {
  const current = game
  const live = () => game === current
  setBusy(true)
  try {
    await action()
    while (live() && !current.outcome && !current.paused && !current.myTurn) {
      await wait(REPLY_DELAY_MS)
      if (!live()) return
      const result = await current.reply()
      if (result === 'good' && !current.recovery) save(current, current.history)
      await follow(current, result)
    }
  } catch (error) {
    console.error(error)
    if (live()) say(`Something went wrong: ${error.message}`, 'bad')
  }
  if (!live()) return
  setBusy(false)
  render()
}

function setBusy(value) {
  busy = value
  document.body.classList.toggle('thinking', value)
}

const attempt = uci => run(async () => {
  const current = game
  const { key: from } = current
  const { key, san } = applyUci(from, uci)
  board.setPosition(key, true)
  const seen = explorer.count(current.color, from, uci)
  const at = current.review && current.reviewed.at
  const result = await current.play(uci)
  if (game !== current) return
  if (result === 'good') say(praise(current, san, seen), 'good')
  if (result === 'same') say(`${san} is what you played. Find something better.`, 'bad')
  if (result === 'repaired') {
    recoveries++
    saved = Math.min(saved, at)
    say(`${san} is better. Carry on from here.`, 'good')
  }
  await follow(current, result)
})

function praise({ recovery, history }, san, seen) {
  if (recovery) return `${san} works. Keep the pressure on.`
  if (!book.has(history.at(-1).from)) return `${san} is good.`
  return seen ? `${san} is good. Chosen ${plural(seen, 'time')} before.` : `${san} is good, and new to you.`
}

async function follow(current, result) {
  if (game !== current) return
  if (result === 'mistake') {
    const { san, cp, best, hold } = current.recovery
    const task = hold > 0 ? 'reach a stable advantage' : 'show that the advantage is gone'
    say(`${san} takes you from ${pawns(best)} to ${pawns(cp)}. Now play ${colorName(current.side)} and ${task}.`, 'bad')
  }
  if (result === 'slide') {
    const { moves, cp, highCp } = current.review
    say(`You slid from ${pawns(highCp)} to ${pawns(cp)} over ${moves.length} moves. Step back and improve one.`, 'bad')
  }
  if (result === 'refuted') {
    recoveries++
    say(`Refuted! That is why ${current.recovery.san} was a mistake.`, 'good')
  }
  if (result === 'over') await conclude(current)
  if (game === current) render()
}

function save(current, line, result) {
  if (game !== current) return
  explorer.record(current.color, line, { start: saved, result, level })
  saved = line.length
}

function say(text, tone = '') {
  $('feedback').textContent = text
  $('feedback').className = tone
}

function render() {
  const { history, key, outcome, recovery, review } = game
  document.body.classList.toggle('red', !!(recovery || review) && !game.paused)
  document.body.classList.toggle('dungeon', !!dungeon)
  document.body.classList.toggle('dark', !!dungeon && game.dark > 0)
  $('dungeon').hidden = !dungeon
  if (dungeon) {
    const { level: current, goal, lives } = dungeon
    drawDungeon($('dungeon'), { level: current, goal, lives, maxLives: LIVES, cleared: cleared(), dark: game.dark })
    document.body.style.setProperty('--hue', levelInfo(levelReached(history)).hue)
  }
  if (board.getOrientation() !== game.side) board.setOrientation(game.side)
  board.setPosition(key, true)
  board.removeMarkers(MARKER_TYPE.square)
  const last = history.at(-1)
  if (last) markMove(last.uci, MARKER_TYPE.square)
  board.removeMarkers(MARKER_TYPE.framePrimary)
  if (review && !outcome) renderStepper(review)
  if (game.refuted) markMove(game.refuted.uci, MARKER_TYPE.framePrimary)
  board.removeArrows()
  if (outcome?.lesson) {
    drawArrow(ARROW_TYPE.danger, outcome.lesson.played)
    drawArrow(ARROW_TYPE.success, outcome.lesson.better)
  }
  $('go-back').hidden = !game.paused
  $('stepper').hidden = !review || !!outcome

  $('opening').textContent = [START, ...history.map(h => h.key)].map(k => book.name(k)).filter(Boolean).at(-1) ?? 'Openings'
  const line = document.createElement('span')
  line.textContent = history.map((h, i) => (i % 2 ? '' : `${i / 2 + 1}. `) + h.san).join(' ')
  $('moves').replaceChildren(line)
  $('moves').classList.toggle('long', line.offsetWidth > $('moves').clientWidth)

  $('feedback').hidden = !!outcome
  $('result').hidden = !outcome
  if (outcome) renderOutcome()
  renderTree()
}

// The highest level of the opponents who first played the moves of a line.
function levelReached(history) {
  const levels = explorer.levels(game.color)
  const replies = history.filter(h => turnOf(h.from) !== game.color)
  return Math.max(1, ...replies.map(({ from, uci }) => levels[from]?.[uci] ?? level))
}

// Maps positions to the level of the opponents who lead there. Doors never opened
// belong to the present level.
function levelsOnMap(color) {
  let nodes
  return key => {
    nodes ??= layoutTree(explorer.edges(color), START, explorer.levels(color)).nodes
    return nodes.get(key)?.level || dungeon.level.number
  }
}

const drawArrow = (type, { uci }) => board.addArrow(type, uci.slice(0, 2), uci.slice(2, 4))
const markMove = (uci, type) => [uci.slice(0, 2), uci.slice(2, 4)].forEach(square => board.addMarker(type, square))

function renderStepper({ moves, cursor }) {
  const { at, uci, san } = game.reviewed
  $('reviewed').textContent = `You played ${Math.floor(at / 2) + 1}${at % 2 ? '…' : '.'} ${san}`
  $('step-back').disabled = cursor === 0
  $('step-forward').disabled = cursor === moves.length - 1
  markMove(uci, MARKER_TYPE.framePrimary)
}

function renderTree() {
  const { color, recovery, outcome } = game
  const line = recovery ? game.history.slice(0, recovery.at) : game.history
  const path = [START, ...line.map(h => h.key)]
  const here = path.at(-1)
  const choosing = !outcome && turnOf(here) === color && book.has(here)
  const options = choosing ? goodOptions(book, here, game.advantage) : []
  const found = options.filter(m => explorer.count(color, here, m.uci)).length
  $('caption').textContent = [
    game.paused ? `Refuted in ${plural(recovery.held, 'move')}`
      : recovery && !outcome ? `Refute it: ${recovery.held} of ${RECOVERY_MOVES} moves held`
      : options.length ? `${found} of ${plural(options.length, 'good move')} found here`
      : outcome || book.has(here) ? '' : 'Out of theory',
    dungeon ? describeClearance(cleared(), dungeon.goal) : `${plural(explorer.wins(color), 'line')} won as ${colorName(color)}`,
  ].filter(Boolean).join(' · ')
  $('map').hidden = $('clearing').hidden = !dungeon
  $('tree').toggleAttribute('hidden', !!dungeon)
  if (dungeon) {
    $('map').style.top = `${$('board').offsetTop + $('board').offsetHeight}px`
    if (plan) mapView.show(plan, line.map(h => h.uci), { levelOf: levelsOnMap(color), focus: $('clearing'), over: !!outcome })
    return
  }
  drawTree($('tree'), {
    edges: explorer.edges(color), ends: explorer.ends(color), path, unfound: options.length - found,
    levels: explorer.levels(color),
  })
}

function renderOutcome() {
  const { result, cp, lesson } = game.outcome
  const { recovery, review } = game
  $('eval').textContent = pawns(cp)
  $('reason').textContent =
    result === 'won' ? `You win. ${boardAt(game.key).isCheckmate() ? 'That is checkmate' : 'Your advantage is stable'}.`
    : result === 'drawn' ? 'A draw, without a mistake.'
    : recovery ? `You lose. ${recovery.san} was a mistake${lesson ? `, and ${lesson.better.san} was the way to show it` : ''}.`
    : review?.inTheDark && lesson ? `You lose, with no torch. ${lesson.better.san} was better than ${lesson.played.san}.`
    : lesson ? `You lose. ${lesson.played.san} was your loosest move, and ${lesson.better.san} was better.`
    : 'You lose.'
  $('summary').textContent = fate ?? [
    plural(Math.ceil((recovery ? recovery.at : game.history.length) / 2), 'move'),
    `${recoveries} recovered`,
  ].join(' · ')
  $('analysis').href = analysisUrl(game.record.toPgn(), game.color, game.history.length)
}

function renderSettings() {
  const practice = settings.elements.mode.value === 'practice'
  $('opponent').hidden = !practice
  $('rules').hidden = practice
}
$('rules').textContent = `Clear lines by winning them. At ${percent(GOAL)} clearance you go up a level, where stronger ` +
  `opponents open new doors. You have ${LIVES} lives, and lose a level when they run out. Win a lost line to get its life back. ` +
  `Your torch lets you recover from one error, then takes ${RELIGHT_MOVES} good moves to relight.`

const legalMoves = (from, to) =>
  boardAt(game.key).moves({ verbose: true }).filter(m => m.from === from && (!to || m.to === to))

board.enableMoveInput(event => {
  switch (event.type) {
    case INPUT_EVENT_TYPE.moveInputStarted:
      return !busy && game.myTurn && legalMoves(event.squareFrom).length > 0
    case INPUT_EVENT_TYPE.validateMoveInput: {
      const [move, ...others] = legalMoves(event.squareFrom, event.squareTo)
      if (!move) return false
      if (!others.length) queueMicrotask(() => attempt(move.lan))
      else board.showPromotionDialog(event.squareTo, game.side, ({ piece }) => {
        const chosen = piece && [move, ...others].find(m => m.promotion === piece[1])
        if (chosen) attempt(chosen.lan)
      })
      return false
    }
  }
})

for (const [id, direction] of [['step-back', -1], ['step-forward', 1]]) {
  $(id).addEventListener('click', () => {
    if (busy) return
    game.step(direction)
    render()
  })
}
$('go-back').addEventListener('click', () => {
  game.goBack()
  say(`Now find something better than ${game.refuted.san}.`)
  render()
})
$('again').addEventListener('click', newGame)
$('new-game').addEventListener('click', newGame)
$('start-fresh').addEventListener('click', () => {
  if (!confirm('Erase your map, levels and lives for both colours? This cannot be undone.')) return
  for (const progress of [explorer, ...Object.values(dungeons)]) progress.forget()
  location.reload()
})
$('menu-button').addEventListener('click', () => {
  $('leaving').hidden = !dungeon || !inPeril()
  $('menu').showModal()
})
$('menu').addEventListener('click', event => { if (event.target === $('menu')) $('menu').close() })
window.addEventListener('resize', renderTree)
settings.addEventListener('change', () => {
  renderSettings()
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(Object.fromEntries(new FormData(settings))))
  newGame()
})
renderSettings()
newGame()
