import { BORDER_TYPE, Chessboard, INPUT_EVENT_TYPE } from './vendor/cm-chessboard/src/Chessboard.js'
import { ARROW_TYPE, Arrows } from './vendor/cm-chessboard/src/extensions/arrows/Arrows.js'
import { MARKER_TYPE, Markers } from './vendor/cm-chessboard/src/extensions/markers/Markers.js'
import { PromotionDialog } from './vendor/cm-chessboard/src/extensions/promotion-dialog/PromotionDialog.js'
import { Analyst } from './analyst.js'
import { Book, START, applyUci, boardAt, other, turnOf, winPercent } from './book.js'
import { Atlas } from './atlas.js'
import { Dungeon, GOAL, clearanceOf } from './dungeon.js'
import { describeTrip, drawDungeon } from './dungeonview.js'
import { Engine } from './engine.js'
import { Expedition } from './expedition.js'
import { Explorer } from './explorer.js'
import { Game } from './game.js'
import { givesAway, goodOptions } from './judgement.js'
import { levelInfo } from './levels.js'
import { MapView } from './mapview.js'
import { RATINGS, loadMaia } from './maia.js'
import { humanStyle, opponent, perfectStyle } from './opponent.js'
import { watchPointer } from './pointer.js'
import { analysisUrl } from './record.js'
import { RECOVERY_MOVES } from './refutation.js'
import { layoutTree } from './treelayout.js'
import { drawTree } from './treeview.js'
import { colorName, evalFor, limitFor, percent, plural } from './wording.js'

const REPLY_DELAY_MS = 250
const STOCKFISH = 'Stockfish'
const SETTINGS_KEY = 'openings-settings'

const $ = id => document.getElementById(id)
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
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

// A Game in practice, or an Expedition into a dungeon.
let game
// The dungeon of the expedition, if it is one, and its plan.
let dungeon
let plan
// The level of the opponent.
let level
let recoveries
let saved
let busy = false
// Whether the trainee has turned the board around.
let isFlipped = false

const pick = list => list[Math.floor(Math.random() * list.length)]

// The trainee's side, and the positions for the opponent to head for: when
// replaying, those that lead to a line lost before, if there is one.
function pickSide(colors, replaying) {
  const all = colors.map(side => ({ side, toward: replaying ? explorer.towardLosses(side) : new Set() }))
  const withLosses = all.filter(({ toward }) => toward.size)
  return pick(withLosses.length ? withLosses : all)
}

const cleared = () => (plan ? clearanceOf(plan) : 0)

function newGame() {
  const { mode, color, rating, advantage, replay } = Object.fromEntries(new FormData(settings))
  const colors = color === 'random' ? ['w', 'b'] : [color]
  const away = mode === 'dungeon' ? colors.filter(c => dungeons[c].journey) : []
  const { side, toward } = pickSide(away.length ? away : colors, Math.random() < Number(replay))
  const entering = mode === 'dungeon' ? dungeons[side] : null
  if (entering !== dungeon) plan = null
  dungeon = entering
  level = dungeon ? dungeon.level.number : levelNamed(rating)
  recoveries = saved = 0
  isFlipped = false
  const shared = {
    analyst, color: side, advantage: Number(advantage),
    opponent: opponent(dungeon ? dungeon.style : styleNamed(rating), toward),
    onMove: () => { if (game === started) render() },
  }
  const started = dungeon ? new Expedition({
    ...shared, dungeon,
    onEnter: (history, start) => explorer.record(side, history, { start, level }),
  }) : new Game(shared)
  game = started
  if (game.recovery) sayMistake(game)
  else say(away.length ? `You are still out there, as ${colorName(side)}.` : `You play ${colorName(side)}.`)
  render()
  run(() => dungeon && game.arrive())
  survey()
}

// Brings the plan of the dungeon up to date.
async function survey() {
  if (!dungeon) return
  const current = game
  const surveyed = await dungeon.plan()
  if (game !== current) return
  plan = surveyed
  render()
}

// Records the result of a game.
async function conclude(current) {
  const { soundHistory, outcome: { result, via } } = current
  if (dungeon) {
    const end = via === 'portal' ? 'won' : result === 'died' ? 'lost' : null
    explorer.record(current.color, soundHistory, { start: soundHistory.length, result: end, level })
  } else save(current, soundHistory, result)
}

// Runs one trainee action, then the opponent's replies until it is the trainee's
// turn again. A new game abandons it.
async function run(action) {
  const current = game
  const live = () => game === current
  setBusy(true)
  try {
    await action()
    while (live() && current.theirTurn) {
      await wait(REPLY_DELAY_MS)
      if (!live()) return
      const result = await current.reply()
      if (!dungeon && result === 'good' && !current.recovery) save(current, current.history)
      await follow(current, result)
    }
  } catch (error) {
    console.error(error)
    if (live()) say(`Something went wrong: ${error.message}`, 'bad')
  }
  if (!live()) return
  setBusy(false)
  if (dungeon) sayPortal(current)
  render()
  survey()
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

function praise({ recovery, history, side }, san, seen) {
  if (recovery) return `${san} works, from ${evalFor(side, recovery.evals.at(-2))} to ${evalFor(side, recovery.evals.at(-1))}.`
  const { from, uci } = history.at(-1)
  const known = book.theory(from).find(m => m.uci === uci)
  if (known && givesAway(winPercent(book.best(from)), known.cp, game.advantage)) {
    return `${san} is in the book, but it takes you from ${evalFor(side, book.best(from))} to ${evalFor(side, known.cp)}.`
  }
  if (!book.has(from)) return `${san} is good.`
  return seen ? `${san} is good. Chosen ${plural(seen, 'time')} before.` : `${san} is good, and new to you.`
}

function sayMistake({ color, side, recovery: { san, cp, best, hold } }) {
  const task = hold > 0 ? 'reach a stable advantage' : 'show that the advantage is gone'
  say(`${san} takes you from ${evalFor(color, best)} to ${evalFor(color, cp)}. Now play ${colorName(side)} and ${task}${dungeon ? ', or die' : ''}.`, 'bad')
}

// Tells of a portal, once the trainee has arrived at one.
function sayPortal({ color, outcome, free, footing, refuted }) {
  if (outcome || refuted || !free || !footing.portal) return
  say(boardAt(game.key).isCheckmate() ? 'Checkmate! There is a portal to town.'
    : `You have a stable advantage of ${evalFor(color, footing.cp)}. There is a portal to town.`, 'good')
}

async function follow(current, result) {
  if (game !== current) return
  if (result === 'mistake') sayMistake(current)
  if (result === 'slide') {
    const { moves, cp, highCp } = current.review
    say(`You slid from ${evalFor(current.color, highCp)} to ${evalFor(current.color, cp)} over ${moves.length} moves. Step back and improve one.`, 'bad')
  }
  if (result === 'refuted') {
    recoveries++
    say(`Refuted, at ${evalFor(current.side, current.recovery.evals.at(-1))}! That is why ${current.recovery.san} was a mistake.`, 'good')
  }
  if (result === 'ambush') say(`Ambush! ${colorName(turnOf(current.history.at(-1).from))} plays ${current.history.at(-1).san} this time.`, 'bad')
  if (result === 'back') say(`Back at ${lineText(current.history)}`)
  if (result === 'over') await conclude(current)
  if (game === current) render()
}

function save(current, line, result) {
  if (game !== current) return
  explorer.record(current.color, line, { start: saved, result, level })
  saved = line.length
}

let said = {}
function say(text, tone = '') {
  said = { text, tone }
  hint(text, tone)
}

// Says something only until the next render.
function hint(text, tone = '') {
  $('feedback').textContent = text
  $('feedback').className = tone
}

const nameOf = keys => [START, ...keys].map(key => book.name(key)).filter(Boolean).at(-1) ?? 'Openings'
const lineText = history => history.map((h, i) => (i % 2 ? '' : `${i / 2 + 1}. `) + h.san).join(' ')

function render() {
  const { history, key, outcome, recovery, review, lesson } = game
  const isFight = !!dungeon && !outcome && !recovery && !!game.footing && !game.free
  const wasPreviewed = !!previewed
  previewed = null
  pointer.forget()
  hint(said.text, said.tone)
  document.body.classList.remove('preview')
  document.body.classList.toggle('red', !!(recovery || review) && !game.paused)
  document.body.classList.toggle('dungeon', !!dungeon)
  document.body.classList.toggle('fight', isFight)
  $('dungeon').hidden = !dungeon
  if (dungeon) {
    drawDungeon($('dungeon'), {
      level: dungeon.level, goal: GOAL, carried: dungeon.carried, cleared: cleared(),
    })
    document.body.style.setProperty('--hue', levelInfo(levelReached(history)).hue)
  }
  const facing = isFlipped ? other(game.color) : game.color
  if (board.getOrientation() !== facing) board.setOrientation(facing)
  board.setPosition(key, !wasPreviewed)
  board.removeMarkers(MARKER_TYPE.square)
  const last = history.at(-1)
  if (last) markMove(last.uci, MARKER_TYPE.square)
  board.removeMarkers(MARKER_TYPE.framePrimary)
  if (review && !outcome) renderStepper(review)
  if (game.refuted) markMove(game.refuted.uci, MARKER_TYPE.framePrimary)
  board.removeArrows()
  if (lesson) {
    drawArrow(ARROW_TYPE.danger, lesson.played)
    drawArrow(ARROW_TYPE.success, lesson.better)
  }
  $('go-back').hidden = !game.paused
  $('stepper').hidden = !review || !!outcome

  $('opening').textContent = nameOf(history.map(h => h.key))
  const line = document.createElement('span')
  line.textContent = lineText(history)
  $('moves').replaceChildren(line)
  $('moves').classList.toggle('long', line.offsetWidth > $('moves').clientWidth)

  $('talk').hidden = !!outcome
  $('standing').hidden = !recovery
  $('standing').textContent = recovery ? evalFor(game.side, recovery.evals.at(-1)) : ''
  $('fight').hidden = !isFight
  $('back').hidden = !dungeon || !game.free
  $('portal').hidden = !dungeon || !game.free || !game.footing.portal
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
      : recovery && !outcome ? `Refute it: ${recovery.held} of ${RECOVERY_MOVES} moves held, stay ${limitFor(game.side, recovery.hold)}`
      : options.length ? `${found} of ${plural(options.length, 'good move')} found`
      : outcome || book.has(here) ? '' : 'Out of theory',
    dungeon ? '' : `${plural(explorer.wins(color), 'line')} won as ${colorName(color)}`,
  ].filter(Boolean).join(' · ')
  $('map').hidden = $('clearing').hidden = !dungeon
  $('tree').toggleAttribute('hidden', !!dungeon)
  if (dungeon) {
    $('map').style.top = `${$('board').offsetTop + $('board').offsetHeight}px`
    if (plan) mapView.show(plan, outcome?.result === 'home' ? [] : line.map(h => h.uci), {
      levelOf: levelsOnMap(color), focus: $('clearing'),
      isExplored: ({ parent, uci }) => explorer.count(color, parent.key, uci) > 0,
      isCleared: ({ parent, uci }) => dungeon.isCleared(applyUci(parent.key, uci).key),
    })
    return
  }
  drawTree($('tree'), {
    edges: explorer.edges(color), ends: explorer.ends(color), path, unfound: options.length - found,
    levels: explorer.levels(color),
  })
}

function renderOutcome() {
  $('analysis').href = analysisUrl(game.record.toPgn(), game.color, game.history.length)
  $('again').textContent = dungeon ? 'Set out' : 'Again'
  if (dungeon) {
    const { figure, reason, summary } = describeTrip(game.outcome, {
      level: dungeon.level, goal: GOAL, score: dungeon.score, color: game.color, lesson: game.lesson,
    })
    $('eval').textContent = figure
    $('reason').textContent = reason
    $('summary').textContent = summary
    return
  }

  const { result, cp, lesson } = game.outcome
  const { recovery, review } = game
  $('eval').textContent = evalFor(game.side, cp)
  $('reason').textContent =
    result === 'won' ? `You win. ${boardAt(game.key).isCheckmate() ? 'That is checkmate' : 'Your advantage is stable'}.`
    : result === 'drawn' ? 'A draw, without a mistake.'
    : recovery ? `You lose. ${recovery.san} was a mistake${lesson ? `, and ${lesson.better.san} was the way to show it` : ''}.`
    : lesson ? `You lose. ${lesson.played.san} was your loosest move, and ${lesson.better.san} was better.`
    : 'You lose.'
  $('summary').textContent = [
    plural(Math.ceil((recovery ? recovery.at : game.history.length) / 2), 'move'),
    `${recoveries} recovered`,
  ].join(' · ')
}

function renderSettings() {
  const practice = settings.elements.mode.value === 'practice'
  $('opponent').hidden = !practice
  $('new-game').hidden = !practice
  $('rules').hidden = practice
}
$('rules').textContent = 'Clear as many rooms as you can, and get back to town alive to keep them. On stable ground you may go ' +
  'back or play on. On unstable ground you must play on. If you make a mistake, refute it or die. A stable ' +
  `advantage opens a portal to town. At ${percent(GOAL)} clearance you go up a level.`

// The step that the trainee is pointing at on the map.
let previewed = null
const mayTravel = () => !!dungeon && !busy && !game.outcome && !game.recovery && (game.myTurn || game.free)

function preview(step) {
  if (!mayTravel()) return
  const isPlace = !!step && !step.fog && (!step.back || game.free)
  if (!isPlace) render()
  mapView.highlight(step)
  if (step?.fog) hint('Fog. Find the way there on the board.')
  else if (step && !isPlace) hint('This ground is unstable. You must play on.', 'bad')
  if (!isPlace) return
  const { history, key, color } = game
  const keys = step.back ? history.slice(0, turnOf(key) === color ? -2 : -1).map(h => h.key)
    : [...history.map(h => h.key), applyUci(key, step.uci).key]
  previewed = step
  document.body.classList.add('preview')
  board.removeMarkers(MARKER_TYPE.square)
  if (step.uci) markMove(step.uci, MARKER_TYPE.square)
  board.setPosition(keys.at(-1) ?? START)
  $('opening').textContent = keys.length ? nameOf(keys) : 'Town'
  hint(step.back ? 'Go back here?' : `Play ${applyUci(key, step.uci).san}?`)
}

const goBack = () => run(async () => {
  const current = game
  await follow(current, await current.back())
})

function travel(step) {
  if (!mayTravel() || step.fog) return
  if (previewed) render()
  if (step.uci) attempt(step.uci)
  else if (game.free) goBack()
}

const pointer = watchPointer($('explored'), {
  targetAt: (x, y) => (mayTravel() ? mapView.stepAt(x, y) : null),
  same: (a, b) => a?.uci === b?.uci && a?.back === b?.back && a?.fog === b?.fog,
  preview, act: travel,
})

const legalMoves = (from, to) =>
  boardAt(game.key).moves({ verbose: true }).filter(m => m.from === from && (!to || m.to === to))

board.enableMoveInput(event => {
  switch (event.type) {
    case INPUT_EVENT_TYPE.moveInputStarted:
      if (previewed) {
        render()
        return false
      }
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
  if (busy) return
  run(() => game.goBack())
  say(`Now find something better than ${game.refuted.san}.`)
  render()
})
$('back').addEventListener('click', goBack)
$('flip').addEventListener('click', () => {
  isFlipped = !isFlipped
  render()
})
$('portal').addEventListener('click', () => run(async () => follow(game, await game.takePortal())))
$('again').addEventListener('click', newGame)
$('new-game').addEventListener('click', newGame)
$('start-fresh').addEventListener('click', () => {
  if (!confirm('Erase your map, levels and rooms for both colours? This cannot be undone.')) return
  for (const progress of [explorer, ...Object.values(dungeons)]) progress.forget()
  location.reload()
})
$('menu-button').addEventListener('click', () => {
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
