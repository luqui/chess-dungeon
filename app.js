import { BORDER_TYPE, Chessboard, INPUT_EVENT_TYPE } from './vendor/cm-chessboard/src/Chessboard.js'
import { ARROW_TYPE, Arrows } from './vendor/cm-chessboard/src/extensions/arrows/Arrows.js'
import { MARKER_TYPE, Markers } from './vendor/cm-chessboard/src/extensions/markers/Markers.js'
import { PromotionDialog } from './vendor/cm-chessboard/src/extensions/promotion-dialog/PromotionDialog.js'
import { Analyst } from './analyst.js'
import { Book, START, applyUci, boardAt, historyOf, other, positionAfter, turnOf, winPercent } from './book.js'
import { Castle } from './castle.js'
import { celebrate, prepareScene } from './ceremony.js'
import { CREDITS, SOURCE } from './credits.js'
import { cueOfStep, listenTo } from './cues.js'
import { backup, handOver } from './device.js'
import { Dungeon } from './dungeon.js'
import { drawCombo, drawDungeon, write } from './dungeonview.js'
import { GOAL, Quest } from './quest.js'
import { drawDuel, drawHeld } from './duelview.js'
import { Engine } from './engine.js'
import { Expedition } from './expedition.js'
import { Explorer } from './explorer.js'
import { Game } from './game.js'
import { FULL, Flame, OUT, glowAt } from './flame.js'
import { Hints, encounterAfter, encounterIn, isUrgent } from './hints.js'
import { HallsView, STEP_MS } from './hallsview.js'
import { LanternView } from './lanternview.js'
import { givesAway, goodOptions } from './judgement.js'
import { LEVELS, RATINGS, levelInfo } from './levels.js'
import { ascend, descend } from './longwalk.js'
import { DIAMOND, loadArt, lootIcon } from './loot.js'
import { loadMasonry } from './masonry.js'
import { BRILLIANT } from './merit.js'
import { mayUse } from './offers.js'
import { humanStyle, opponent, perfectStyle } from './opponent.js'
import { watchPointer } from './pointer.js'
import { SETTINGS_KEY, mirrored, pack, replace, restore, unpack } from './progress.js'
import { analysisUrl } from './record.js'
import { RECOVERY_MOVES } from './refutation.js'
import { connect } from './remote.js'
import { remembered } from './remembered.js'
import { drawSeal, placeOfSeal, sealFor } from './seal.js'
import { Speaker } from './speaker.js'
import { spinTo } from './spin.js'
import { StakeView } from './stakeview.js'
import { drawGate, drawNews, drawQuest } from './townview.js'
import { drawTree } from './treeview.js'
import { captions, climb, ending, hints as hintTexts, news, noteOnMove, pointing, remarks, standing } from './voice.js'
import { explored, gemsOf } from './warren.js'
import { WarrenView } from './warrenview.js'
import { evalFor, moveText } from './wording.js'

const REPLY_DELAY_MS = 250
const REPLAY_DELAY_MS = 350
// How long the trainee may stay somewhere before they are reminded of an urgent hint.
const STUCK_MS = 45000
// How likely each reply is to lead towards dropped loot, where one does.
const GRAVE_PULL = 0.8
const STOCKFISH = 'Stockfish'
// Whose moves the map goes by outside the book: about those of the players in it.
const MAP_RATING = 1500

const $ = id => document.getElementById(id)
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
function startEngine() {
  const worker = new Worker('vendor/stockfish/stockfish-19-lite-single.js')
  const engine = new Engine(line => worker.postMessage(line))
  worker.onmessage = ({ data }) => String(data).split('\n').forEach(line => engine.receive(line))
  worker.onerror = e => engine.fail(new Error(e.message || 'the engine could not load'))
  return engine
}

const predict = remembered(connect(new Worker('maiaworker.js', { type: 'module' })))
const styleNamed = name =>
  name === STOCKFISH ? perfectStyle(book, analyst) : humanStyle(book, moves => predict(Number(name), moves))
const levelNamed = name => (name === STOCKFISH ? RATINGS.length : RATINGS.indexOf(Number(name))) + 1

if (backup) await restore(localStorage, backup)
else navigator.storage?.persist?.()
const storage = backup ? mirrored(localStorage, backup) : localStorage

const settings = $('settings')
settings.elements.opponent.append(...[...RATINGS, STOCKFISH].map(name => new Option(name)))
const savedSettings = JSON.parse(storage.getItem(SETTINGS_KEY) ?? '{}')
settings.elements.color.value = savedSettings.color ?? 'random'
settings.elements.opponent.value = savedSettings.opponent ?? '1600'
settings.elements.replay.value = savedSettings.replay ?? '0.25'
settings.elements.advantage.value = savedSettings.advantage ?? '150'
settings.elements.ahead.value = savedSettings.ahead ?? '200'
settings.elements.mistakes.value = savedSettings.mistakes ?? 'punishable'
settings.elements.sound.value = savedSettings.sound ?? 'on'
settings.elements.turning.value = savedSettings.turning ?? 'on'

const speaker = new Speaker()
speaker.isOn = settings.elements.sound.value === 'on'

const [bookData] = await Promise.all([fetch('book.json').then(response => response.json()), loadArt(), loadMasonry()])
const book = new Book(bookData)
const analyst = new Analyst(book, startEngine(), { predict })
const explorer = new Explorer(storage, book)
const quest = new Quest(storage)
const hints = new Hints(storage)
const dungeons = Object.fromEntries(['w', 'b'].map(color => [color, new Dungeon(quest, color, predict)]))

const board = new Chessboard($('board'), {
  position: START,
  assetsUrl: 'vendor/cm-chessboard/assets/',
  style: { borderType: BORDER_TYPE.none, pieces: { file: '../../cburnett/pieces.svg' }, animationDuration: 200 },
  extensions: [{ class: Markers, props: { autoMarkers: MARKER_TYPE.frame } }, { class: Arrows }, { class: PromotionDialog }],
})

const sealed = Object.assign(document.createElement('div'), { id: 'seal', ariaHidden: 'true' })
$('board').append(sealed)

const stake = new StakeView($('stake'), $('sky'))
const flame = new Flame()
const lantern = new LanternView($('lantern'), flame)
const hallsView = new HallsView($('map'), { flame, onDraw: (now, seconds) => lantern.draw(now, seconds) })
const gates = [...document.querySelectorAll('.gate')].map(element => ({
  element, color: element.dataset.color, map: new WarrenView(element.querySelector('.view')),
}))

// A Game in practice, an Expedition into a dungeon, or null in town.
let game = null
// Tells what there is to hear in the game since it was last asked.
let hear = () => []
// The moves up to what is on the board, or null before anything is.
let placed = null
// The dungeon of the expedition, by the gate it went in, if it is one.
let dungeon
// The level that the halls take their colour from.
let level
let saved
let busy = false
// Whether the trainee has turned the board around.
let isFlipped = false
// The side at the bottom of the board, once it `hasTurned`.
let facing = board.getOrientation()
let hasTurned = Promise.resolve()

const pick = list => list[Math.floor(Math.random() * list.length)]

// Shows either the town or the board.
function show(place) {
  $('town').hidden = place !== 'town'
  $('play').hidden = place !== 'play'
  window.scrollTo(0, 0)
}

// Comes to town, with the outcome of a trip if there was one.
function enterTown(trip = null) {
  announce()
  clearTimeout(stuck)
  game = dungeon = null
  setBusy(false)
  document.body.className = 'town'
  show('town')
  const hint = trip && encounterAfter(trip.outcome)
  drawNews($('news'), trip && news(trip.outcome, {
    color: trip.color, level: quest.level, place: placeOf(trip.soundHistory),
  }), trip?.outcome.elos, hints.comesUp(hint, 'town') ? hintTexts[hint] : '')
  if (trip) $('news').querySelector('.analysis').href = analysisOf(trip)
  drawTown()
  if (trip?.outcome.rose) openLevel(quest)
}

async function openLevel({ level }) {
  await prepareScene(level.number)
  await celebrate($('ceremony'), { level, goal: GOAL, onCrown: () => speaker.play({ kind: 'level' }) })
}

function drawTown() {
  drawQuest($('quest'), quest)
  gates.forEach(renderGate)
}

function renderGate({ element, color, map }) {
  const at = dungeons[color]
  const { graves, journey } = at
  drawGate(element, {
    color, level: quest.level, away: quest.away, dropped: graves.reduce((sum, { count }) => sum + count, 0),
    places: graves.map(grave => placeOf(historyOf(grave.line))),
  })
  const nodes = explored(castleOf(at))
  map.show({
    color, nodes, nameOf: key => book.name(key), way: journey?.line.length ? positionAfter(historyOf(journey.line)) : null,
    graves: graves.map(grave => positionAfter(historyOf(grave.line))), gems: gemsOf(nodes),
  })
}

function start(created) {
  game = created
  hear = listenTo(game)
  placed = null
  isFlipped = false
  remark = {}
  show('play')
  render()
}

// Enters a dungeon, or goes on where the trainee left it.
function setOut(color) {
  dungeon = dungeons[color]
  level = quest.level.number
  const steering = dungeon.graves.length ? [dungeon.waysToGraves, GRAVE_PULL] : [maybeTowardLosses(color)]
  start(new Expedition({
    ...playersOf(color, opponent(dungeon.style, ...steering)), dungeon, ahead: aheadOfTrainee(),
    onEnter: (history, start) => explorer.record(color, history, { start, level }),
    onAppraise: () => { if (game?.color === color && dungeon) renderTree() },
  }))
  run(async () => {
    await game.arrive()
    lookAhead(game)
  })
}

function practise() {
  const { color, opponent: chosen } = settings.elements
  const colors = color.value === 'random' ? ['w', 'b'] : [color.value]
  dungeon = null
  level = levelNamed(chosen.value)
  saved = 0
  const side = pick(colors)
  start(new Game({
    ...playersOf(side, opponent(styleNamed(chosen.value), maybeTowardLosses(side))),
    helper: levelInfo(level).rating + aheadOfTrainee(),
  }))
  run(() => {})
}

const aheadOfTrainee = () => Number(settings.elements.ahead.value)

const maybeTowardLosses = color =>
  Math.random() < Number(settings.elements.replay.value) ? explorer.towardLosses(color) : new Set()

function playersOf(color, opponent) {
  return {
    analyst, color, advantage: Number(settings.elements.advantage.value), opponent,
    forgiving: settings.elements.mistakes.value === 'punishable',
    onMove: () => { if (game?.color === color) render() },
  }
}

// Begins again under new settings. A trip goes on where it was.
function restart() {
  if (!game) return
  if (dungeon) setOut(game.color)
  else practise()
}

// Records the result of a game.
function conclude(current) {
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
    while (live() && current.theirTurn && !current.isWalking) {
      await wait(REPLY_DELAY_MS)
      if (!live()) return
      const result = await current.reply()
      if (!dungeon && result === 'good' && !current.recovery) save(current, current.history)
      await follow(current, result)
    }
  } catch (error) {
    console.error(error)
    if (live()) remark = remarks.failure(error.message)
  }
  if (!live()) return
  setBusy(false)
  render()
}

function setBusy(value) {
  busy = value
  document.body.classList.toggle('thinking', value)
}

// Plays a move of the trainee, on the board or by walking through its door. Resolves to its result.
async function attempt(uci, isWalking = false) {
  const current = game
  const { key: from } = current
  const { key, san } = applyUci(from, uci)
  board.setPosition(key, true)
  place([...current.history, { uci, san }])
  const seen = explorer.count(current.color, from, uci)
  const { review } = current
  const reviewed = review && current.reviewed
  remark = {}
  const result = await (isWalking ? current.walk(uci) : current.play(uci))
  if (game !== current) return
  const about = judged(from, uci, san, seen)
  if (result === 'good') remark = current.recovery ? remarks.held(san) : {
    note: noteOnMove(current.color, { ...about, earned: current.earned }),
    isBrilliant: !!current.earned?.count && current.earned.merit === BRILLIANT,
    seal: dungeon && sealFor(uci, { merits: dungeon.merits(from), isBest: dungeon.isBest(from, uci), earned: current.earned, isTheory: about.isTheory }),
  }
  if (result === 'slip') remark = remarks.slip(san)
  if (result === 'same') remark = remarks.same(san)
  if (result === 'repaired') {
    saved = Math.min(saved, reviewed.at)
    remark = remarks.repaired(san, reviewed.san)
  }
  await follow(current, result)
  return result
}

// What there is to say about a move, with its `cost` if the book has it though it is bad.
function judged(from, uci, san, seen) {
  const known = book.theory(from).find(m => m.uci === uci)
  const best = book.best(from)
  const isBad = known && givesAway(winPercent(best), known.cp, game.advantage)
  return { san, seen, isTheory: !!known, cost: isBad ? [best, known.cp] : null }
}

async function follow(current, result) {
  if (game !== current) return
  if (['mistake', 'slide', 'refuted', 'sunk', 'back'].includes(result)) remark = {}
  if (result === 'mistake' && dungeon) remark = remarks.hurt(current.hasDropped ? quest.multiplier : null)
  if (result === 'sunk' && dungeon) remark = remarks.hurt(null)
  if (result === 'ambush') {
    const { from, san } = current.history.at(-1)
    remark = { ...remarks.ambush({ color: turnOf(from), san }), seal: remark.seal }
  }
  if (current.reclaimed) remark = { ...remarks.reclaimed, seal: remark.seal }
  if (result === 'over') {
    conclude(current)
    if (current.outcome.result === 'home') {
      if (current.outcome.via === 'walk') await climbToTown()
      return game === current && enterTown(current)
    }
  }
  if (game !== current) return
  render()
  if (result === 'mistake') await showAgain(current.history.at(-1))
  if (dungeon) lookAhead(current)
}

// A failure shows once the trainee climbs.
const lookAhead = trip => trip.foresee().catch(() => {})

// Shows the last climb of a trip that is over, up the stair from the first hall.
function climbToTown() {
  drawSeal(sealed, null)
  say(pointing.home)
  for (const id of ['back', 'yield', 'portal', 'halt']) $(id).hidden = true
  board.setPosition(START, true)
  place([])
  board.removeMarkers(MARKER_TYPE.square)
  $('opening').textContent = nameOf([])
  $('moves').replaceChildren()
  showHalls([])
  return hallsView.ascend()
}

function save(current, line, result) {
  if (game !== current) return
  explorer.record(current.color, line, { start: saved, result, level })
  saved = line.length
}

// What there is to add to where the game stands, until the next move.
let remark = {}

function say({ title, detail = '', note = '', tone = '', isBrilliant = false }) {
  if (title !== undefined) write($('state'), title)
  write($('detail'), detail)
  write($('note'), note)
  if (isBrilliant) $('note').append(lootIcon(DIAMOND))
  $('words').className = tone
}

const nameOf = keys => [START, ...keys].map(key => book.name(key)).filter(Boolean).at(-1) ?? 'Starting position'
const lineText = history => history.map((h, i) => (i % 2 ? '' : `${i / 2 + 1}. `) + h.san).join(' ')
// A place by its name and the last move there.
const placeOf = history => ({ name: nameOf(history.map(h => h.key)).split(':')[0], move: moveText(history) })

// Lets the step to a line be heard as it comes on the board.
function place(history) {
  const cue = cueOfStep(placed, history)
  placed = [...history]
  if (cue) speaker.play(cue)
}

// In a battle the trainee may sit on the other side of the board.
function sideAtBottom() {
  const side = settings.elements.turning.value === 'on' ? game.side : game.color
  return isFlipped ? other(side) : side
}

function face(side) {
  if (side === facing) return
  facing = side
  hasTurned = placed ? spinTo(board, $('board'), side) : board.setOrientation(side)
}

// Gives the hint about what the trainee comes upon once the game waits for them, and again if they stay for long.
let stuck
function drawHint() {
  clearTimeout(stuck)
  const id = busy ? null : encounterIn(game, { isDungeon: !!dungeon, carried: quest.carried })
  const place = game.history.map(h => h.uci).join(' ')
  $('hint').textContent = hints.comesUp(id, place) ? hintTexts[id] : ''
  if (!isUrgent(id)) return
  stuck = setTimeout(() => {
    hints.remind(id, place)
    drawHint()
  }, STUCK_MS)
}

// Shows a mistake once more from where the trainee sits now, who is to refute it.
async function showAgain({ from, key }) {
  await hasTurned
  board.setPosition(from)
  await wait(REPLAY_DELAY_MS)
  await board.setPosition(key, true)
}

function announce() {
  hear().forEach(cue => speaker.play(cue))
}

function render() {
  if (!game || game.outcome?.result === 'home') return
  announce()
  const { history, key, outcome, recovery, review, lesson } = game
  const wasPreviewed = !!previewed
  previewed = null
  pointer.forget()
  say(outcome ? ending(outcome, game) : { ...standing(game, !!dungeon) ?? { tone: '' }, ...remark })
  drawHint()
  document.body.classList.remove('preview')
  document.body.classList.toggle('red', !!(recovery || review) && !game.paused && !outcome)
  document.body.classList.remove('town')
  document.body.classList.toggle('dungeon', !!dungeon)
  document.body.classList.toggle('died', outcome?.result === 'died')
  document.body.classList.toggle('over', !!outcome)
  document.body.classList.toggle('danger', !!game.isInDanger)
  burn(outcome ? OUT : dungeon ? glowAt(game.stands) : FULL)
  $('dungeon').hidden = !dungeon
  if (dungeon) {
    drawDungeon($('dungeon'), {
      level: quest.level, progress: quest.progress, hearts: game.hearts,
    })
    document.body.style.setProperty('--hue', levelInfo(levelReached(history)).hue)
  }
  face(sideAtBottom())
  board.setPosition(key, !wasPreviewed)
  place(history)
  drawSeal(sealed, remark.seal ?? null, facing)
  board.removeMarkers(MARKER_TYPE.square)
  const last = history.at(-1)
  if (last) markMove(last.uci, MARKER_TYPE.square)
  board.removeMarkers(MARKER_TYPE.framePrimary)
  renderStepper()
  if (game.refuted) markMove(game.refuted.uci, MARKER_TYPE.framePrimary)
  board.removeArrows()
  if (lesson) {
    drawArrow(ARROW_TYPE.danger, lesson.played)
    drawArrow(ARROW_TYPE.success, lesson.better)
  }
  if (recovery?.held === 0 && !outcome) drawArrow(ARROW_TYPE.danger, recovery)
  if (recovery?.hint && !outcome) drawArrow(ARROW_TYPE.success, { uci: recovery.hint })
  $('go-back').hidden = !game.paused

  $('opening').textContent = nameOf(history.map(h => h.key))
  const line = document.createElement('span')
  line.textContent = lineText(history)
  $('moves').replaceChildren(line)
  $('moves').classList.toggle('long', line.offsetWidth > $('moves').clientWidth)

  $('standing').hidden = !recovery || !!outcome
  $('standing').textContent = recovery ? evalFor(game.side, recovery.evals.at(-1)) : ''
  drawWays()
  $('result').hidden = !outcome
  if (outcome) renderOutcome()
  renderTree()
}

// Sets how bright the lantern burns.
function burn(glow) {
  flame.go(glow, performance.now())
  document.body.style.setProperty('--glow', glow)
}

// Whoever is on a long walk can only stop.
function drawWays() {
  const isOnWay = isOnLongWalk()
  const isFree = !!dungeon && game.free && !isOnWay
  $('back').hidden = !isFree
  $('back').textContent = climb(game.hallsToTown)
  $('yield').hidden = isOnWay || !mayYield()
  $('portal').hidden = !isFree || !game.footing?.portal
  $('halt').hidden = !isOnWay || !!game.outcome
  $('halt').disabled = isOnWay && longWalk.isStopped
}

// The highest level at which the opponent's moves in a line were first met.
function levelReached(history) {
  const levels = explorer.levels(game.color)
  const replies = history.filter(h => turnOf(h.from) !== game.color)
  return Math.max(1, ...replies.map(({ from, uci }) => levels[from]?.[uci] ?? level))
}

// Whether the opponent waits for the trainee, who walks.
const mayYield = () => !!dungeon && game.theirTurn && game.isWalking

// The likely moves from places outside the book, by the lines there. They are null until they are known.
const likely = new Map()
const LIKELY = 0.05

function guessFrom(line) {
  const id = line.join(' ')
  if (!likely.has(id)) {
    likely.set(id, null)
    predict(MAP_RATING, line).then(moves => {
      likely.set(id, Object.keys(moves).filter(uci => moves[uci] >= LIKELY))
      if (dungeon && game.history.map(h => h.uci).join(' ') === id) renderTree()
    }).catch(() => likely.delete(id))
  }
  return likely.get(id) ?? []
}

const castleOf = (dungeon, guess) =>
  new Castle({ book, dungeon, explorer, advantage: Number(settings.elements.advantage.value), guess })

function showHalls(history) {
  const line = history.map(h => h.uci)
  const castle = castleOf(dungeon, guessFrom)
  hallsView.show({
    line, castle: dungeon, focus: $('clearing'), isDanger: game.isInDanger, isBarred: game.isInDanger && !!game.footing,
    hasPortal: game.footing ? game.free && game.footing.portal : null,
    doorsOf: (moves, taken) => castle.furnish(moves, taken),
  })
}

const drawArrow = (type, { uci }) => board.addArrow(type, uci.slice(0, 2), uci.slice(2, 4))
const markMove = (uci, type) => [uci.slice(0, 2), uci.slice(2, 4)].forEach(square => board.addMarker(type, square))

function renderStepper() {
  const { review, outcome } = game
  const [mayGoBack, mayGoOn] = [-1, 1].map(direction => game.mayStep(direction))
  $('stepper').hidden = !!outcome || !(review || mayGoBack || mayGoOn)
  $('step-back').disabled = !mayGoBack
  $('step-forward').disabled = !mayGoOn
  $('reviewed').textContent = captions.retry
  if (!review || outcome) return
  $('reviewed').textContent = captions.reviewed(game.reviewed)
  markMove(game.reviewed.uci, MARKER_TYPE.framePrimary)
}

// The point in the window where the seal of the trainee's move is, if theirs is the last one on the board.
function sourceOfElos() {
  const last = placed?.at(-1)
  if (!last || turnOf(positionAfter(placed.slice(0, -1))) !== game.color) return null
  const { x, y } = placeOfSeal(last.uci.slice(2, 4), facing)
  const { left, top, width } = $('board').getBoundingClientRect()
  return { x: left + (x * width) / 8, y: top + (y * width) / 8 }
}

function renderTree() {
  const { color, recovery, outcome } = game
  const line = recovery ? game.history.slice(0, recovery.at) : game.history
  const path = [START, ...line.map(h => h.key)]
  const here = path.at(-1)
  const choosing = !outcome && turnOf(here) === color && book.has(here)
  const options = choosing ? goodOptions(book, here, game.advantage) : []
  const found = options.filter(m => explorer.count(color, here, m.uci)).length
  const isRefuting = !!recovery && !outcome
  document.body.classList.toggle('duel', isRefuting)
  $('caption').textContent = isRefuting || dungeon || !options.length ? '' : captions.found(found, options.length)
  $('stake').hidden = !!outcome
  $('combo').hidden = !dungeon || !!outcome
  if (dungeon) drawCombo($('combo'), quest)
  if (dungeon) stake.show(quest.purse, sourceOfElos())
  else $('stake').textContent = captions.won(explorer.wins(color), color)
  $('map').hidden = !dungeon
  $('clearing').hidden = !dungeon || isRefuting
  $('pad').hidden = !dungeon || isRefuting || !!outcome
  $('held').hidden = !isRefuting
  $('duel').toggleAttribute('hidden', !isRefuting)
  $('tree').toggleAttribute('hidden', !!dungeon || isRefuting)
  if (isRefuting) return renderDuel(game)
  if (dungeon) {
    showHalls(line)
    return drawPad()
  }
  drawTree($('tree'), {
    edges: explorer.edges(color), ends: explorer.ends(color), path, unfound: options.length - found,
    levels: explorer.levels(color),
  })
}

function renderDuel({ side, recovery: { best, held, evals, hold } }) {
  drawHeld($('held'), { held, moves: RECOVERY_MOVES })
  drawDuel($('duel'), { side, before: -best, evals, hold, moves: RECOVERY_MOVES })
}

const analysisOf = ({ record, color, history }) => analysisUrl(record.toPgn(), color, history.length)

function renderOutcome() {
  const { lesson, side } = game
  $('result').querySelector('.analysis').href = analysisOf(game)
  $('again').textContent = dungeon ? 'Return to town' : 'Play again'
  $('lesson').hidden = !lesson
  for (const name of ['played', 'better']) {
    const [move, value] = $('lesson').querySelectorAll(`.${name} td`)
    move.textContent = lesson?.[name].san ?? ''
    value.textContent = lesson?.[name].cp === undefined ? '' : evalFor(side, lesson[name].cp)
  }
}

// The step that the trainee is pointing at on the map.
let previewed = null
const mayTravel = () => !!game && !!dungeon && !busy && !game.outcome && !game.recovery && (game.myTurn || game.free)

function preview(step) {
  if (!mayTravel()) return
  const isPlace = !!step && (!!step.uci || (!!step.back && game.free))
  if (!isPlace) render()
  hallsView.highlight(step)
  if (step?.portal) say(pointing.portal)
  else if (step?.fog) say(pointing.fog)
  else if (step && !isPlace) say(pointing.stuck)
  if (!isPlace) return
  const { history, key } = game
  const keys = step.back ? history.slice(0, -1).map(h => h.key)
    : [...history.map(h => h.key), applyUci(key, step.uci).key]
  previewed = step
  document.body.classList.add('preview')
  board.removeMarkers(MARKER_TYPE.square)
  if (step.uci) markMove(step.uci, MARKER_TYPE.square)
  board.setPosition(keys.at(-1) ?? START)
  $('opening').textContent = step.back && game.hallsToTown === 1 ? 'Town gate' : nameOf(keys)
  if (step.back) return say(game.hallsToTown === 1 ? pointing.home : pointing.back)
  const { san } = applyUci(key, step.uci)
  if (dungeon.refuted(key).includes(step.uci)) return say(pointing.refuted(san))
  if (step.depthOfGrave) return say(pointing.loot(step.depthOfGrave))
  const isCleared = dungeon.isCleared(keys.at(-1))
  say(game.myTurn ? pointing.move(san, isCleared) : pointing.reply(san, isCleared))
}

// Goes somewhere by `step(game)`, without a move by the trainee.
async function go(step) {
  const current = game
  remark = {}
  const result = await step(current)
  await follow(current, result)
  return result
}
const goBack = () => run(() => go(trip => trip.back()))
const takePortal = () => run(async () => follow(game, await game.takePortal()))
const letThemMove = () => run(() => go(trip => trip.reply()))
const walkThrough = uci => (game.myTurn ? attempt(uci, true) : go(trip => trip.walk(uci)))

// The walk of many halls that a `trip` is on, or null. It ends in the next hall after stop().
let longWalk = null
const isOnLongWalk = () => !!game && longWalk?.trip === game

function walkFar(walk) {
  if (!mayTravel()) return
  if (previewed) render()
  hallsView.highlight(null)
  const trip = game
  const { promise: stopped, resolve } = Promise.withResolvers()
  const current = longWalk = {
    trip, isStopped: false,
    stop() {
      this.isStopped = true
      resolve()
      drawWays()
    },
  }
  drawWays()
  return run(async () => {
    try {
      await walk(trip, { rest: () => Promise.race([wait(STEP_MS), stopped]), isStopped: () => current.isStopped || game !== trip })
    } finally {
      if (longWalk === current) longWalk = null
    }
  })
}
const climbHome = () => walkFar((trip, pace) => ascend(trip, { climb: () => go(() => trip.back()), ...pace }))
const goToLoot = uci => walkFar((trip, pace) =>
  descend(trip, uci, { towardLoot: line => castleOf(dungeon, guessFrom).towardLoot(line), walk: walkThrough, ...pace }))

function travel(step) {
  if (!mayTravel() || step.fog) return
  if (previewed) render()
  hallsView.highlight(null)
  if (step.portal) takePortal()
  else if (step.depthOfGrave) goToLoot(step.uci)
  else if (step.uci) run(() => walkThrough(step.uci))
  else if (game.free) goBack()
}

// Whether there is nothing to climb out of, as the trip has not begun.
const isAtGate = () => !game.history.length && !game.free

function pointedAt(x, y) {
  const step = mayTravel() ? hallsView.stepAt(x, y) : null
  return step?.back && isAtGate() ? null : step
}

const pointer = watchPointer($('explored'), {
  targetAt: pointedAt,
  same: (a, b) => a?.uci === b?.uci && a?.back === b?.back && a?.portal === b?.portal && a?.fog === b?.fog && a?.depthOfGrave === b?.depthOfGrave,
  preview, act: travel,
})

// Plays a move made on the board, for whichever side is to move.
const moveTo = uci => (game.myTurn ? attempt(uci) : walkThrough(uci))

const legalMoves = (from, to) =>
  boardAt(game.key).moves({ verbose: true }).filter(m => m.from === from && (!to || m.to === to))

board.enableMoveInput(event => {
  switch (event.type) {
    case INPUT_EVENT_TYPE.moveInputCanceled:
    case INPUT_EVENT_TYPE.moveInputFinished:
      return board.removeLegalMovesMarkers()
    case INPUT_EVENT_TYPE.moveInputStarted:
      if (previewed) {
        render()
        return false
      }
      {
        const moves = !busy && (game.myTurn || mayYield()) ? legalMoves(event.squareFrom) : []
        board.addLegalMovesMarkers(moves)
        return moves.length > 0
      }
    case INPUT_EVENT_TYPE.validateMoveInput: {
      const [move, ...others] = legalMoves(event.squareFrom, event.squareTo)
      if (!move) return false
      if (!others.length) queueMicrotask(() => run(() => moveTo(move.lan)))
      else board.showPromotionDialog(event.squareTo, turnOf(game.key), ({ piece }) => {
        const chosen = piece && [move, ...others].find(m => m.promotion === piece[1])
        if (chosen) run(() => moveTo(chosen.lan))
      })
      return false
    }
  }
})

for (const [id, direction] of [['step-back', -1], ['step-forward', 1]]) {
  $(id).addEventListener('click', () => {
    if (busy) return
    remark = {}
    game.step(direction)
    render()
  })
}
function takeBack() {
  if (busy) return
  remark = {}
  run(() => game.goBack())
  render()
}
$('go-back').addEventListener('click', takeBack)
$('back').addEventListener('click', climbHome)
$('halt').addEventListener('click', () => longWalk?.stop())
// A click on the map stops a long walk before it can mean anything else.
$('explored').addEventListener('click', event => {
  if (!isOnLongWalk()) return
  event.stopPropagation()
  longWalk.stop()
}, { capture: true })
$('yield').addEventListener('click', letThemMove)
function flip() {
  isFlipped = !isFlipped
  render()
}
$('flip').addEventListener('click', flip)
$('portal').addEventListener('click', takePortal)
const goOn = () => (dungeon ? enterTown(game) : practise())
$('again').addEventListener('click', goOn)
$('practise').addEventListener('click', practise)
for (const { element, color } of gates) element.addEventListener('click', () => setOut(color))

const linkTo = (href, text) => Object.assign(document.createElement('a'), { href, textContent: text, target: '_blank', rel: 'noopener' })
$('credits').querySelector('.source').href = SOURCE
$('credits').querySelector('ul').replaceChildren(...CREDITS.map(({ title, by, license, source, text }) => {
  const item = document.createElement('li')
  item.append(source ? linkTo(source, title) : title, `, by ${by}. `, text ? linkTo(text, license) : license)
  return item
}))
$('show-credits').addEventListener('click', () => $('credits').showModal())
// The apps have no other window to open a text in.
$('credits').addEventListener('click', async event => {
  const link = event.target.closest('a')
  if (!link || link.origin !== location.origin) return
  event.preventDefault()
  $('terms').querySelector('pre').textContent = await (await fetch(link.href)).text()
  $('terms').showModal()
})

// The arrow keys, and those on the pad, take the pawn through the dungeon, one step for each press.
const strides = {
  ArrowLeft: () => preview(hallsView.sidle(-1)),
  ArrowRight: () => preview(hallsView.sidle(1)),
  ArrowUp: () => (game.free ? travel({ back: true }) : preview({ back: true })),
  ArrowDown: () => {
    const step = hallsView.facing
    if (step?.fog) preview(step)
    else if (step) travel(step)
    else if (mayYield()) letThemMove()
  },
}
const leadsNowhere = {
  ArrowUp: isAtGate,
  ArrowDown: () => !hallsView.facing && !mayYield(),
}

function stride(key) {
  if (!mayTravel() || leadsNowhere[key]?.()) return
  strides[key]()
  drawPad()
}

const padKeys = $('pad').querySelectorAll('button')

function drawPad() {
  for (const button of padKeys) button.ariaDisabled = String(!!leadsNowhere[button.dataset.key]?.())
}

for (const button of padKeys) button.addEventListener('click', () => stride(button.dataset.key))
// The pad does not take the focus from the keys.
$('pad').addEventListener('mousedown', event => event.preventDefault())

document.addEventListener('keydown', event => {
  if (!game || event.metaKey || event.ctrlKey || event.altKey || document.querySelector('dialog[open]')) return
  if (event.target.closest('button, a, select') && event.key === 'Enter') return
  if (isOnLongWalk() && (event.key === 'Escape' || event.key in strides)) {
    event.preventDefault()
    if (!event.repeat) longWalk.stop()
    return
  }
  const isShown = id => !$(id).hidden
  const press = {
    f: flip,
    ...(isShown('stepper') && { ArrowLeft: () => $('step-back').click(), ArrowRight: () => $('step-forward').click() }),
    ...(mayTravel() && Object.fromEntries(Object.keys(strides).map(key => [key, () => stride(key)]))),
    Enter: () => (isShown('result') ? goOn() : isShown('go-back') && takeBack()),
  }[event.key]
  if (!press) return
  event.preventDefault()
  if (!event.repeat || !['ArrowUp', 'ArrowDown'].includes(event.key)) press()
})

$('start-fresh').addEventListener('click', () => {
  if (!confirm('Erase your map, level and elos? This cannot be undone.')) return
  for (const progress of [explorer, quest, hints]) progress.forget()
  location.reload()
})
$('save-copy').addEventListener('click', () => {
  handOver('chess-dungeon.json', pack(storage)).catch(error => alert(`The copy could not be saved: ${error.message}`))
})
$('load-copy').addEventListener('click', () => $('copy').click())
$('copy').addEventListener('change', async ({ target }) => {
  const [file] = target.files
  if (!file) return
  try {
    const saved = unpack(await file.text())
    if (!confirm('Replace your map, level and elos by those in the copy? This cannot be undone.')) return
    replace(storage, saved)
    location.reload()
  } catch (error) {
    alert(error.message)
  } finally {
    target.value = ''
  }
})
$('testing').hidden = !mayUse('choose a level')
for (const button of document.querySelectorAll('.menu')) {
  button.addEventListener('click', () => {
    $('to-town').hidden = !game
    drawHints()
    const { number: current } = quest.level
    $('put-on-level').replaceChildren(...Array.from({ length: Math.max(LEVELS, current) }, (_, i) => {
      const { number, name, rating } = levelInfo(i + 1)
      return new Option(`${number} \u00b7 ${name} (${rating})`, number, false, number === current)
    }))
    $('to-town').textContent = dungeon ? 'Pause this run' : 'Leave practice'
    $('menu').showModal()
  })
}
function drawHints() {
  $('hints').hidden = !hints.met.length
  $('hints').querySelector('ul').replaceChildren(...hints.met.map(id => Object.assign(document.createElement('li'), { textContent: hintTexts[id] })))
}
$('forget-hints').addEventListener('click', () => {
  hints.forget()
  drawHints()
})
$('to-town').addEventListener('click', () => {
  $('menu').close()
  enterTown()
})
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close() })
}
new ResizeObserver(() => { if (game?.recovery && !game.outcome) renderDuel(game) }).observe($('duel'))
window.addEventListener('resize', () => (game ? renderTree() : drawTown()))
settings.addEventListener('change', ({ target }) => {
  if (target.id === 'copy') return
  if (target.id === 'put-on-level') {
    quest.putOn(Number(target.value))
    return location.reload()
  }
  storage.setItem(SETTINGS_KEY, JSON.stringify(Object.fromEntries(new FormData(settings))))
  if (target.name === 'sound') speaker.isOn = target.value === 'on'
  else if (target.name === 'turning') { if (game) render() } else restart()
})

const { away } = quest
if (away) setOut(away)
else enterTown()
