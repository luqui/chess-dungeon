import { START, turnOf } from './book.js'
import { randomFrom } from './chance.js'

export const KEY = 'openings-dungeon'
const COLORS = ['w', 'b']
const formerKey = color => `${KEY}-${color}`
export const KEYS = [KEY, ...COLORS.map(formerKey)]

// What a Quest saved, in the form that it has now, or null. Every older form becomes the next one.
export function readSaved(storage) {
  const state = readElos(storage)
  return state && !state.areHallsAnswered ? unanswered(state) : state
}

// Halls of the opponent used to be cleared by passing through them, with no regard to other replies.
function unanswered(state) {
  for (const [color, { rooms }] of Object.entries(state.sides ?? {})) {
    for (const [key, room] of Object.entries(rooms)) if (turnOf(key) !== color) room.cleared = false
  }
  return { ...state, areHallsAnswered: true }
}

function readElos(storage) {
  const saved = JSON.parse(storage.getItem(KEY) ?? 'null')
  if (saved?.hoard) return saved
  if (!saved && !COLORS.some(color => storage.getItem(formerKey(color)))) return null
  const old = saved ? withGraves(saved) : joined(COLORS.map(color => former(storage, color)))
  const whole = { spent: 0, best: 0, trip: [], away: null, graves: [], ...old }
  whole.sides = Object.fromEntries(COLORS.map(color => [color, { rooms: {}, fallen: [], replies: {}, ...old.sides?.[color] }]))
  return withElos(whole.currency === 'elos' ? whole : exchanged(whole))
}

// Rooms used to hold loot, which the trainee took by entering them. This tells where that of
// some `paying` rooms was.
function lootIn({ away, trip, graves, sides }, isPaying) {
  const lootOf = (color, keys) => keys.filter(key => isPaying(key) && hasLoot(color, key, sides[color].rooms[key]))
  const piles = graves.map(grave => ({ ...grave, elos: lootOf(grave.color, grave.rooms) }))
  const dropped = new Set(piles.flatMap(({ elos }) => elos))
  const undropped = keys => keys.filter(key => !dropped.has(key))
  const isHome = (color, key) => sides[color].rooms[key].cleared && !(color === away && trip.includes(key))
  return {
    hoard: COLORS.flatMap(color => undropped(lootOf(color, Object.keys(sides[color].rooms).filter(key => isHome(color, key))))),
    purse: away ? undropped(lootOf(away, trip)) : [],
    graves: piles.filter(({ elos }) => elos.length),
  }
}

const hasLoot = (color, key, room) => key !== START && turnOf(key) === color && !room?.barren
const heldElo = key => randomFrom(`elo ${key}`)() < 0.5

// The elos of then are named after their rooms alone, so that moves there can still earn all of theirs.
function withElos({ currency, ...state }) {
  const elos = lootIn(state, heldElo)
  for (const { rooms } of Object.values(state.sides)) for (const room of Object.values(rooms)) delete room.barren
  return { ...state, ...elos }
}

// Every room used to hold loot, and levels took twice as much. The trainee stays as far on the
// way to the next level as they were.
function exchanged(state) {
  const home = Math.floor((lootIn(state, () => true).hoard.length - state.spent) / 2)
  return { ...state, best: Math.floor(state.best / 2), spent: lootIn(state, heldElo).hoard.length - home }
}

// Each colour used to have a dungeon of its own.
function former(storage, color) {
  const saved = JSON.parse(storage.getItem(formerKey(color)) ?? '{}')
  const it = { color, level: 1, rooms: {}, trip: [], journey: null, fallen: [], grave: null, best: 0, ...(saved.version || !saved.level ? saved : modernize(saved)) }
  // Levels were not always paid for with loot.
  const home = () => Object.keys(it.rooms).filter(key => it.rooms[key].cleared && !it.trip.includes(key) && hasLoot(color, key, it.rooms[key]))
  it.spent ??= it.level > 1 ? home().length : 0
  return it
}

// Rooms used to be cleared by winning a game there.
function modernize({ level, rooms }) {
  const cleared = Object.entries(rooms ?? {}).map(([key, { won, moves }]) => [key, { cleared: won, moves }])
  return { level, rooms: Object.fromEntries(cleared) }
}

// There used to be one grave at a time. For a while the loot of an older one was destroyed, by
// marking its rooms as barren. Those beyond a portal are marked again when the trainee is there.
function withGraves({ grave, ...saved }) {
  if (grave === undefined) return saved
  const kept = new Set([...saved.trip, ...(grave?.rooms ?? [])])
  for (const { rooms } of Object.values(saved.sides)) {
    for (const [key, room] of Object.entries(rooms)) if (!room.cleared && !room.portal && !kept.has(key)) delete room.barren
  }
  return { ...saved, graves: grave ? [grave] : [] }
}

// One of two trips goes on, and the other is home.
function joined(dungeons) {
  const most = (list, size) => list.reduce((a, b) => (size(b) > size(a) ? b : a), list[0])
  const trip = most(dungeons.filter(d => d.journey), d => d.trip.length)
  return {
    level: Math.max(...dungeons.map(d => d.level)),
    spent: dungeons.reduce((sum, d) => sum + d.spent, 0),
    best: Math.max(...dungeons.map(d => d.best)),
    ...(trip && { away: trip.color, trip: trip.trip, journey: trip.journey }),
    graves: dungeons.filter(d => d.grave).map(({ color, grave }) => ({ color, ...grave })),
    sides: Object.fromEntries(dungeons.map(({ color, rooms, fallen }) => [color, { rooms, fallen, replies: {} }])),
  }
}
