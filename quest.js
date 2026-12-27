import { START, other, turnOf } from './book.js'
import { randomFrom } from './chance.js'
import { levelInfo } from './levels.js'

// How many elos, brought home, open the next level. The opponents of levels are as far apart.
export const GOAL = 100
// How many hearts the trainee sets out with.
export const HEARTS = 5
const ELOS = 'elos'

const holdsElo = key => randomFrom(`elo ${key}`)() < 0.5

const KEY = 'openings-dungeon'
const COLORS = ['w', 'b']
const formerKey = color => `${KEY}-${color}`

const untouched = () => ({ rooms: {}, fallen: [], replies: {} })

// What the trainee has achieved in the dungeon, by whichever gate they went in. There is
// one of them, so they are on one trip at a time, and have one level.
//
// Loot is counted in elos, which are known by the room that they came from. Only the rooms that
// `pays(key)` tells hold one. Rooms are where the trainee is to move,
// outside of town, so that no room is on both sides.
export class Quest {
  constructor(storage, { goal = GOAL, pays = holdsElo } = {}) {
    Object.assign(this, { storage, goal, pays })
    // - `currency` tells what the loot is counted in.
    // - `spent` is how much loot the levels so far have taken.
    // - `best` is the most loot brought home at once.
    // - `away` is the colour that the trainee is on a trip as, or null in town. `trip` lists
    //   the places it came to that were not cleared, and `journey` is where they are.
    // - `hearts` is how many are left on this trip. They are all back in town.
    // - `graves` are where trips were lost with loot that is still there, as { color, line, rooms }.
    // - `sides` has what the trainee knows as each colour: `rooms` maps positions to
    //   { cleared, moves, portal, barren }, with their moves there, whether a portal opened,
    //   and whether there was no loot. `fallen` lists where trips were lost, and `replies`
    //   caches predictions for this level.
    const fresh = {
      currency: ELOS, level: 1, spent: 0, best: 0, away: null, trip: [], journey: null, hearts: HEARTS, graves: [], sides: { w: untouched(), b: untouched() },
    }
    const saved = JSON.parse(storage.getItem(KEY) ?? 'null')
    const old = saved ? withGraves(saved) : joined(COLORS.map(color => former(storage, color)))
    this.state = { ...fresh, ...old }
    if (old.currency !== ELOS) this.#exchange()
  }

  get level() { return levelInfo(this.state.level) }
  get best() { return this.state.best }
  get hearts() { return this.state.hearts }
  get away() { return this.state.away }
  // The rooms whose loot is on this trip, and those whose loot is home. Loot in a grave is
  // neither, even when its room is cleared again.
  get loot() { return this.away ? this.undropped(this.lootOf(this.away, this.state.trip)) : [] }
  get hoard() {
    return COLORS.flatMap(color => {
      const { rooms } = this.side(color)
      const trip = new Set(color === this.away ? this.state.trip : [])
      return this.undropped(this.lootOf(color, Object.keys(rooms).filter(key => rooms[key].cleared && !trip.has(key))))
    })
  }
  get carried() { return this.loot.length }
  // The loot of this level: how much is home, how much is on the way, and how much it takes.
  get progress() { return { home: this.hoard.length - this.state.spent, carried: this.carried, goal: this.goal } }

  // What the trainee is rated: as the first opponent, and one more for each elo brought home.
  get rating() { return levelInfo(1).rating + (this.state.level - 1) * this.goal + this.progress.home }

  side(color) { return this.state.sides[color] }
  lootOf(color, keys) { return keys.filter(key => this.pays(key) && hasLoot(color, key, this.side(color).rooms[key])) }

  // Those of some rooms whose loot is not in a grave.
  undropped(keys) {
    const dropped = new Set(this.state.graves.flatMap(({ color, rooms }) => this.lootOf(color, rooms)))
    return keys.filter(key => !dropped.has(key))
  }

  setOut(color) {
    if (this.away === other(color)) throw new Error('the trainee is on a trip as the other colour')
    this.state.away = color
  }

  // Takes a heart. Returns how many are left.
  hurt() {
    this.state.hearts--
    this.save()
    return this.hearts
  }

  // Ends a trip in town. Returns { banked, isRecord, rose }: how much loot came
  // home, whether that is the most so far, and whether it opened the next level.
  goHome() {
    const { carried: banked } = this
    const isRecord = banked > this.best
    this.state.best = Math.max(banked, this.best)
    for (const key of this.state.trip) this.side(this.away).rooms[key].cleared = true
    this.endTrip()
    const rose = this.progress.home >= this.goal
    if (rose) {
      Object.assign(this.state, { level: this.state.level + 1, spent: this.state.spent + this.goal })
      for (const color of COLORS) this.side(color).replies = {}
    }
    this.save()
    return { banked, isRecord, rose }
  }

  // Every room used to hold loot, and levels took twice as much. The trainee stays as far on the
  // way to the next level as they were.
  #exchange() {
    const { state, pays } = this
    this.pays = () => true
    const home = Math.floor(this.progress.home / 2)
    this.pays = pays
    state.graves = state.graves.filter(({ color, rooms }) => this.lootOf(color, rooms).length)
    Object.assign(state, { currency: ELOS, best: Math.floor(state.best / 2), spent: this.hoard.length - home })
  }

  endTrip() { Object.assign(this.state, { away: null, trip: [], journey: null, hearts: HEARTS }) }

  save() { this.storage.setItem(KEY, JSON.stringify(this.state)) }

  // Erases what is stored. A new Quest then starts at the first level.
  forget() { [KEY, ...COLORS.map(formerKey)].forEach(key => this.storage.removeItem(key)) }
}

const hasLoot = (color, key, room) => key !== START && turnOf(key) === color && !room?.barren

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
