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
import { Cloud } from './cloud.js'
import { backup, handOver } from './device.js'
import { download, PARTS } from './download.js'
import { Dungeon } from './dungeon.js'
import { drawCombo, drawDungeon, write } from './dungeonview.js'
import { GOAL, Quest } from './quest.js'
import { drawDuel } from './duelview.js'
import { Engine } from './engine.js'
import { Expedition } from './expedition.js'
import { Explorer } from './explorer.js'
import { fitText } from './fit.js'
import { Flame, OUT, glowAt } from './flame.js'
import { showHint, SUBJECTS } from './hintview.js'
import { HURT, Hints, encountersAfter, encountersIn } from './hints.js'
import { HallsView, STEP_MS } from './hallsview.js'
import { LanternView } from './lanternview.js'
import { ADVANTAGE, givesAway } from './judgement.js'
import { LEVELS, levelInfo } from './levels.js'
import { ascend, descend } from './longwalk.js'
import { DIAMOND, loadArt, lootIcon } from './loot.js'
import { loadMasonry } from './masonry.js'
import { BRILLIANT } from './merit.js'
import { maySetOut } from './offers.js'
import { opponent } from './opponent.js'
import { watchPointer } from './pointer.js'
import { SETTINGS_KEY, mirrored, pack, replace, restore, unpack } from './progress.js'
import { analysisUrl } from './record.js'
import { RECOVERY_MOVES } from './refutation.js'
import { connect } from './remote.js'
import { remembered } from './remembered.js'
import { drawSeal, placeOfSeal, sealFor } from './seal.js'
import { shopFor } from './shop.js'
import { ShopView } from './shopview.js'
import { Speaker } from './speaker.js'
import { spinTo } from './spin.js'
import { StakeView } from './stakeview.js'
import { drawGate, drawNews, drawQuest } from './townview.js'
import { climb, ending, hints as hintTexts, news, noteOnMove, opening, pointing, remarks, standing } from './voice.js'
import { explored, gemsOf } from './warren.js'
import { WarrenView } from './warrenview.js'
import { evalFor, moveText } from './wording.js'

const REPLY_DELAY_MS = 250
const REPLAY_DELAY_MS = 350
// How long the game waits for the account when it starts, and how long changes may stay on the device alone.
const SYNC_PATIENCE_MS = 4000
const SYNC_MS = 20_000
// How likely each reply is to lead towards dropped loot, where one does.
const GRAVE_PULL = 0.8
// Whose moves the map goes by outside the book: about those of the players in it.
const MAP_RATING = 1500

const $ = id => document.getElementById(id)
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const splash = $('splash')
splash.querySelector('button').addEventListener('click', () => location.reload())
async function orGiveUp(promise) {
  try { return await promise } catch (error) {
    splash.className = 'failed'
    throw error
  }
}
const parts = download(PARTS, share => { splash.querySelector('progress').value = share })
parts.catch(() => {})

function startEngine(file) {
  const worker = new Worker(`vendor/stockfish/stockfish-19-lite-single.js#${encodeURIComponent(URL.createObjectURL(file))}`)
  const engine = new Engine(line => worker.postMessage(line))
  worker.onmessage = ({ data }) => String(data).split('\n').forEach(line => engine.receive(line))
  worker.onerror = e => engine.fail(new Error(e.message || 'the engine could not load'))
  return engine
}

function startMaia(files) {
  const addresses = Object.entries(files).map(([name, file]) => [name, URL.createObjectURL(file)])
  return remembered(connect(new Worker(`maiaworker.js#${new URLSearchParams(addresses)}`, { type: 'module' })))
}

if (backup) await restore(localStorage, backup)
else navigator.storage?.persist?.()
const cloud = new Cloud({ storage: backup ? mirrored(localStorage, backup) : localStorage, ...shopFor(location.origin) })
const { storage } = cloud
const arrival = cloud.arrive(location.href)
history.replaceState(null, '', arrival.address)
if (cloud.isSignedIn) await Promise.race([cloud.sync().catch(console.error), wait(SYNC_PATIENCE_MS)])
cloud.onReplace = () => {
  cloud.close()
  location.reload()
}

const settings = $('settings')
const savedSettings = JSON.parse(storage.getItem(SETTINGS_KEY) ?? '{}')
settings.elements.replay.value = savedSettings.replay ?? '0.25'
settings.elements.ahead.value = savedSettings.ahead ?? '200'
settings.elements.mistakes.value = savedSettings.mistakes ?? 'punishable'
settings.elements.sound.value = savedSettings.sound ?? 'on'
settings.elements.turning.value = savedSettings.turning ?? 'on'

const speaker = new Speaker()
speaker.isOn = settings.elements.sound.value === 'on'

const [files] = await orGiveUp(Promise.all([parts, loadArt(), loadMasonry()]))
const book = new Book(JSON.parse(await files['book.json'].text()))
const predict = startMaia({ network: files['vendor/maia/maia3-5m.onnx'], runtime: files['vendor/onnxruntime/ort-wasm-simd-threaded.wasm'] })
const engine = startEngine(files['vendor/stockfish/stockfish-19-lite-single.wasm'])
const analyst = new Analyst(book, engine, { predict })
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

const shop = new ShopView({ trial: $('trial'), dialog: $('shop'), settings: $('full-game'), levels: $('levels'), cloud, positions: () => quest.positions })
const isLocked = () => !quest.away && !maySetOut({ positions: quest.positions, hasFullGame: cloud.hasFullGame })

let isSyncDue = null
async function sync() {
  clearTimeout(isSyncDue)
  isSyncDue = null
  if (!cloud.isSignedIn) return
  await cloud.sync().catch(console.error)
  shop.draw()
  if (!game) drawTown()
}
cloud.onEdit = () => { isSyncDue ??= setTimeout(sync, SYNC_MS) }
document.addEventListener('visibilitychange', sync)

// The Expedition that the trainee is on, or null in town.
let game = null
// Tells what there is to hear in the game since it was last asked.
let hear = () => []
// The moves up to what is on the board, or null before anything is.
let placed = null
// The dungeon of the expedition, by the gate it went in, or null in town.
let dungeon
// The level that the halls take their colour from.
let level
let busy = false
// Whether the trainee has turned the board around.
let isFlipped = false
// Whether a mistake lowered the multiplier since the trainee came here.
let hasStumbled = false
// Whether the last step led into an ambush.
let isAmbushed = false
// The side at the bottom of the board, once it `hasTurned`.
let facing = board.getOrientation()
let hasTurned = Promise.resolve()

// Shows either the town or the board.
function show(place) {
  $('town').hidden = place !== 'town'
  $('play').hidden = place !== 'play'
  window.scrollTo(0, 0)
}

// Comes to town, with the outcome of a trip if there was one.
function enterTown(trip = null) {
  announce()
  game = dungeon = null
  setBusy(false)
  document.body.className = 'town'
  show('town')
  drawNews($('news'), trip && news(trip.outcome, {
    color: trip.color, level: quest.level, place: placeOf(trip.soundHistory),
  }), trip?.outcome.elos)
  if (trip) $('news').querySelector('.analysis').href = analysisOf(trip)
  drawTown()
  if (trip) giveHints(encountersAfter(trip.outcome), trip)
  if (trip?.outcome.rose) openLevel(quest)
}

async function openLevel({ level }) {
  await prepareScene(level.number)
  await celebrate($('ceremony'), { level, goal: GOAL, onCrown: () => speaker.play({ kind: 'level' }) })
}

function drawTown() {
  shop.drawTrial()
  drawQuest($('quest'), quest)
  gates.forEach(renderGate)
}

function renderGate({ element, color, map }) {
  const at = dungeons[color]
  const { graves, journey } = at
  drawGate(element, {
    color, level: quest.level, away: quest.away, isLocked: isLocked(), dropped: graves.reduce((sum, { count }) => sum + count, 0),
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
  hasStumbled = isAmbushed = false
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
    analyst, dungeon, color, opponent: opponent(dungeon.style, ...steering), advantage: ADVANTAGE, ahead: Number(settings.elements.ahead.value),
    forgiving: settings.elements.mistakes.value === 'punishable',
    onMove: () => { if (game?.color === color) render() },
    onEnter: (history, start) => explorer.record(color, history, { start, level }),
    onAppraise: () => { if (game?.color === color && dungeon) refreshMap() },
  }))
  run(async () => {
    await game.arrive()
    lookAhead(game)
  })
}

const maybeTowardLosses = color =>
  Math.random() < Number(settings.elements.replay.value) ? explorer.towardLosses(color) : new Set()

// Begins again under new settings, where the trip was.
function restart() {
  if (game) setOut(game.color)
}

// Records the result of a trip.
function conclude({ color, soundHistory, outcome: { result, via } }) {
  const end = via === 'portal' ? 'won' : result === 'died' ? 'lost' : null
  explorer.record(color, soundHistory, { start: soundHistory.length, result: end, level })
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
      await follow(current, result)
    }
  } catch (error) {
    console.error(error)
    if (live()) remark = remarks.failure(error.message)
  }
  if (!live()) return
  setBusy(false)
  render()
  giveHints(encountersIn(game, { carried: quest.carried, multiplier: quest.multiplier, hasStumbled, isAmbushed, marksLoot: hallsView.marksLoot }))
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
  remark = {}
  const result = await (isWalking ? current.walk(uci) : current.play(uci))
  if (game !== current) return
  const about = judged(from, uci, san, seen)
  if (result === 'good') remark = current.recovery ? remarks.held(san) : {
    note: noteOnMove(current.color, { ...about, earned: current.earned }),
    isBrilliant: !!current.earned?.count && current.earned.merit === BRILLIANT,
    seal: sealFor(uci, { merits: dungeon.merits(from), isBest: dungeon.isBest(from, uci), earned: current.earned, isTheory: about.isTheory }),
  }
  if (result === 'slip') remark = remarks.slip(san)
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
  isAmbushed = result === 'ambush'
  if (['mistake', 'refuted', 'sunk', 'back'].includes(result)) remark = {}
  if (result === 'sunk') remark = remarks.hurt(null)
  if (result === 'mistake') {
    remark = remarks.hurt(current.hasDropped ? quest.multiplier : null)
    hasStumbled ||= current.hasDropped
    await turnToRefute(current)
  }
  if (result === 'ambush') {
    const { from, san } = current.history.at(-1)
    remark = { ...remarks.ambush({ color: turnOf(from), san }), seal: remark.seal }
  }
  if (current.reclaimed) remark = { ...remarks.reclaimed, seal: remark.seal }
  if (result === 'over') {
    conclude(current)
    if (current.outcome.result === 'home') {
      if (current.outcome.via === 'walk') await climbToTown()
      return game === current && enterTown(current.record.toPgn() ? current : null)
    }
  }
  if (game !== current) return
  render()
  lookAhead(current)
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
  fitText($('opening'), nameOf([]))
  $('moves').replaceChildren()
  showHalls([])
  return hallsView.ascend()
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

const nameOf = keys => opening(book.nameOf(keys), keys.length > 0)
const lineText = history => history.map((h, i) => (i % 2 ? '' : `${i / 2 + 1}. `) + h.san).join(' ')
// A place by its name and the last move there.
const placeOf = history => ({ name: book.nameOf(history.map(h => h.key))?.split(':')[0], move: moveText(history) })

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

// Gives the hints about some matters, one after another, but only those that come up for the first time.
async function giveHints(matters, trip = game) {
  for (const id of matters) {
    if (!hints.meet(id)) continue
    await showHint($('hint'), hintTexts[id], () => SUBJECTS[id]({ trip, hallsView }))
  }
}

// Leads from a mistake to its refutation: the trainee is hurt, the move is taken back, and the board turns. What follows makes the move again.
async function turnToRefute(trip) {
  const { from } = trip.history.at(-1)
  const steps = [
    () => {
      announce()
      document.body.classList.add('red')
      drawStatus()
      return giveHints(HURT)
    },
    () => wait(REPLAY_DELAY_MS),
    () => {
      board.removeMarkers(MARKER_TYPE.square)
      place(trip.history.slice(0, -1))
      return board.setPosition(from, true)
    },
    () => {
      face(sideAtBottom())
      return hasTurned
    },
    () => wait(REPLAY_DELAY_MS),
  ]
  for (const step of steps) if (game === trip) await step()
}

const drawStatus = () => drawDungeon($('dungeon'), { level: quest.level, progress: quest.progress, hearts: game.hearts })

function announce() {
  hear().forEach(cue => speaker.play(cue))
}

function render() {
  if (!game || game.outcome?.result === 'home') return
  announce()
  const { history, key, outcome, recovery, lesson } = game
  const wasPreviewed = !!previewed
  previewed = null
  pointer.forget()
  say(outcome ? ending(outcome) : { ...standing(game) ?? { tone: '' }, ...remark })
  document.body.classList.remove('preview')
  document.body.classList.toggle('red', !!recovery && !game.paused && !outcome)
  document.body.classList.remove('town')
  document.body.classList.add('dungeon')
  document.body.classList.toggle('died', outcome?.result === 'died')
  document.body.classList.toggle('over', !!outcome)
  document.body.classList.toggle('danger', game.isInDanger)
  burn(outcome ? OUT : glowAt(game.stands))
  drawStatus()
  document.body.style.setProperty('--hue', levelInfo(levelReached(history)).hue)
  face(sideAtBottom())
  board.setPosition(key, !wasPreviewed)
  place(history)
  drawSeal(sealed, remark.seal ?? null, facing)
  board.removeMarkers(MARKER_TYPE.square)
  const last = history.at(-1)
  if (last) markMove(last.uci, MARKER_TYPE.square)
  board.removeMarkers(MARKER_TYPE.framePrimary)
  if (game.refuted) markMove(game.refuted.uci, MARKER_TYPE.framePrimary)
  board.removeArrows()
  if (lesson) {
    drawArrow(ARROW_TYPE.danger, lesson.played)
    drawArrow(ARROW_TYPE.success, lesson.better)
  }
  if (recovery?.held === 0 && !outcome) drawArrow(ARROW_TYPE.danger, recovery)
  if (recovery?.hint && !outcome) drawArrow(ARROW_TYPE.success, { uci: recovery.hint })
  $('go-back').hidden = !game.paused

  fitText($('opening'), nameOf(history.map(h => h.key)))
  const line = document.createElement('span')
  line.textContent = lineText(history)
  $('moves').replaceChildren(line)
  $('moves').classList.toggle('long', line.offsetWidth > $('moves').clientWidth)

  drawWays()
  $('result').hidden = !outcome
  if (outcome) renderOutcome()
  renderMap()
}

// Sets how bright the lantern burns.
function burn(glow) {
  flame.go(glow, performance.now())
  document.body.style.setProperty('--glow', glow)
}

// Whoever is on a long walk can only stop.
function drawWays() {
  const isOnWay = isOnLongWalk()
  const isFree = game.free && !isOnWay
  $('back').hidden = !isFree
  $('back').textContent = climb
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
const mayYield = () => game.theirTurn && game.isWalking

// The likely moves from places outside the book, by the lines there. They are null until they are known.
const likely = new Map()
const LIKELY = 0.05

function guessFrom(line) {
  const id = line.join(' ')
  if (!likely.has(id)) {
    likely.set(id, null)
    predict(MAP_RATING, line).then(moves => {
      likely.set(id, Object.keys(moves).filter(uci => moves[uci] >= LIKELY))
      if (dungeon && game.history.map(h => h.uci).join(' ') === id) refreshMap()
    }).catch(() => likely.delete(id))
  }
  return likely.get(id) ?? []
}

const castleOf = (dungeon, guess) =>
  new Castle({ book, dungeon, explorer, advantage: ADVANTAGE, guess })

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

// Whether the trainee may look back at the moves that they tried, to replace one.
const isStepping = () => !game.outcome && !!game.recovery

function step(direction) {
  if (busy || !game.mayStep(direction)) return
  remark = {}
  game.step(direction)
  render()
}

// The point in the window where the seal of the trainee's move is, if theirs is the last one on the board.
function sourceOfElos() {
  const last = placed?.at(-1)
  if (!last || turnOf(positionAfter(placed.slice(0, -1))) !== game.color) return null
  const { x, y } = placeOfSeal(last.uci.slice(2, 4), facing)
  const { left, top, width } = $('board').getBoundingClientRect()
  return { x: left + (x * width) / 8, y: top + (y * width) / 8 }
}

// Shows what became known of the place. While the game is busy that waits, as all is drawn afterwards.
const refreshMap = () => { if (!busy) renderMap() }

function renderMap() {
  const { recovery, outcome } = game
  const isRefuting = !!recovery && !outcome
  document.body.classList.toggle('duel', isRefuting)
  $('stake').hidden = !!outcome
  $('combo').hidden = !!outcome
  drawCombo($('combo'), quest)
  stake.show(quest.purse, sourceOfElos())
  $('clearing').hidden = isRefuting
  $('pad').hidden = !!outcome
  document.body.classList.toggle('stepping', isRefuting)
  $('duel').hidden = !isRefuting
  document.body.classList.toggle('sunk', isRefuting && !!recovery.isSunk)
  if (isRefuting) {
    const { best, evals, hold, held, done, isSunk } = recovery
    drawDuel($('duel'), { side: game.side, before: -best, evals, hold, held, done, isSunk, moves: RECOVERY_MOVES })
  } else showHalls(recovery ? game.history.slice(0, recovery.at) : game.history)
  drawPad()
}

const analysisOf = ({ record, color, history }) => analysisUrl(record.toPgn(), color, history.length)

function renderOutcome() {
  const { lesson, side } = game
  $('result').querySelector('.analysis').href = analysisOf(game)
  $('lesson').hidden = !lesson
  for (const name of ['played', 'better']) {
    const [move, value] = $('lesson').querySelectorAll(`.${name} td`)
    move.textContent = lesson?.[name].san ?? ''
    value.textContent = lesson?.[name].cp === undefined ? '' : evalFor(side, lesson[name].cp)
  }
}

// The step that the trainee is pointing at on the map.
let previewed = null
const mayTravel = () => !!game && !busy && !game.outcome && !game.recovery && (game.myTurn || game.free)

function preview(step) {
  if (!mayTravel()) return
  const isPlace = !!step && (!!step.uci || (!!step.back && game.free))
  if (!isPlace) render()
  hallsView.highlight(step)
  if (step?.portal) say(pointing.portal)
  else if (step?.fog) say(pointing.fog(step.isBrilliant))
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
  fitText($('opening'), step.back && game.hallsToTown === 1 ? 'Town gate' : nameOf(keys))
  if (step.back) return say(game.hallsToTown === 1 ? pointing.home : pointing.back)
  const { san } = applyUci(key, step.uci)
  if (dungeon.refuted(key).includes(step.uci)) return say(pointing.refuted(san))
  if (step.dropped) return say(pointing.loot(step.dropped))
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
  else if (step.dropped) goToLoot(step.uci)
  else if (step.uci) run(() => walkThrough(step.uci))
  else if (game.free) goBack()
}

const pointedAt = (x, y) => (mayTravel() ? hallsView.stepAt(x, y) : null)

const pointer = watchPointer($('explored'), {
  targetAt: pointedAt,
  same: (a, b) => a?.uci === b?.uci && a?.back === b?.back && a?.portal === b?.portal && a?.fog === b?.fog && a?.isBrilliant === b?.isBrilliant && a?.dropped === b?.dropped,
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
const goOn = () => enterTown(game)
$('again').addEventListener('click', goOn)
for (const { element, color } of gates) element.addEventListener('click', () => (isLocked() ? shop.offer() : setOut(color)))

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
  ArrowDown: () => !hallsView.facing && !mayYield(),
}

// What the keys do instead while the trainee looks back, as directions in time.
const backAndForth = { ArrowLeft: -1, ArrowRight: 1 }

function stride(key) {
  if (isStepping()) return step(backAndForth[key])
  if (!mayTravel() || leadsNowhere[key]?.()) return
  strides[key]()
  drawPad()
}

const padKeys = $('pad').querySelectorAll('button')

function drawPad() {
  for (const button of padKeys) {
    const { key, walk, step } = button.dataset
    button.ariaLabel = isStepping() && step ? step : walk
    button.ariaDisabled = String(isStepping() ? !game.mayStep(backAndForth[key]) : !!leadsNowhere[key]?.())
  }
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
    ...((isStepping() || mayTravel()) && Object.fromEntries(Object.keys(isStepping() ? backAndForth : strides).map(key => [key, () => stride(key)]))),
    Enter: () => (isShown('result') ? goOn() : isShown('go-back') && takeBack()),
  }[event.key]
  if (!press) return
  event.preventDefault()
  if (!event.repeat || !['ArrowUp', 'ArrowDown'].includes(event.key)) press()
})

$('start-fresh').addEventListener('click', () => {
  if (!confirm('Erase your map, level and elos? This cannot be undone.')) return
  cloud.startAnew(() => { for (const progress of [explorer, quest, hints]) progress.forget() })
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
    cloud.startAnew(() => replace(storage, saved))
    location.reload()
  } catch (error) {
    alert(error.message)
  } finally {
    target.value = ''
  }
})
for (const button of document.querySelectorAll('.menu')) {
  button.addEventListener('click', () => {
    $('to-town').hidden = !game
    shop.draw()
    $('reset-hints').disabled = !hints.met.length
    const { number: current } = quest.level
    $('put-on-level').replaceChildren(...Array.from({ length: Math.max(LEVELS, current) }, (_, i) => {
      const { number, name, rating } = levelInfo(i + 1)
      return new Option(`${number} \u00b7 ${name} (${rating})`, number, false, number === current)
    }))
    $('menu').showModal()
  })
}
$('reset-hints').addEventListener('click', ({ target }) => {
  hints.forget()
  target.disabled = true
})
$('to-town').addEventListener('click', () => {
  $('menu').close()
  enterTown()
})
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('click', event => { if (event.target === dialog && dialog !== $('hint')) dialog.close() })
}
window.addEventListener('resize', () => {
  if (!game) return drawTown()
  fitText($('opening'))
  renderMap()
})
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

// The first answers take the longest.
await orGiveUp(Promise.all([predict(quest.strength, []), engine.grade(START, { lines: 1, nodes: 1 })]))
splash.hidden = true
const { away } = quest
if (away) setOut(away)
else enterTown()
if (arrival.hasPaid) shop.welcome().then(() => { if (!game) drawTown() })
else if (arrival.wantsToBuy && !cloud.isPaid) shop.buy()
