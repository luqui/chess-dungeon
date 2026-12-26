import { START, applyUci, turnOf } from './book.js'
import { levelInfo } from './levels.js'

// How much loot, brought home, opens the next level.
export const GOAL = 500
// How likely a cleared door is to be opened again, next to one that is not.
const REVISIT = 0.25
const RECORDED_PLIES = 60

// The clearance of a plan, or of any wing in it.
export function clearanceOf({ key, state, answers, final, rooms }) {
  if (!answers) return rooms.reduce((sum, room) => sum + room.share * clearanceOf(room), 0)
  const here = state === 'cleared' ? 1 : 0
  const beyond = Math.max(final ? here : 0, ...rooms.map(clearanceOf))
  return key === START ? beyond : (here + beyond) / 2
}

const isCleared = ({ state, rooms }) => !rooms.length && state === 'cleared'

// The final rooms of a plan that are cleared, and were not part of a cleared room in
// an earlier one.
export function newlyCleared(before, after) {
  if (before && isCleared(before)) return []
  if (!after.rooms.length) return isCleared(after) ? [after] : []
  return after.rooms.flatMap(room => newlyCleared(before?.rooms.find(r => r.uci === room.uci), room))
}

const keysOf = history => [START, ...history.map(h => h.key)]

// The rooms that one colour can meet, and which of them the trainee has cleared.
// `predict` maps a rating and the moves so far to { uci: probability }.
//
// Rooms cleared on a trip only stay cleared once the trainee is home. Those of a trainee
// who dies lie in a grave there. Clearing that place brings them back into the trip, but
// the next death takes its place.
//
// A door is an opponent's reply. It is open when the opponent of the level leads
// there with a chance of at least the level's cutoff, given the trainee's moves.
//
// Each room that is cleared gives one loot, unless there was a portal there or on the way:
// nothing is learned by winning a won game.
//
// Clearance has a meaning in terms of an opponent who only opens doors, against the
// best of the answers the trainee has given so far. In each room they stop with a chance
// of one half, or else go on until there are no doors. Clearance is the chance that
// they stop in a cleared room.
export class Dungeon {
  constructor(storage, color, predict, goal = GOAL) {
    Object.assign(this, { storage, color, predict, goal, storageKey: `openings-dungeon-${color}` })
    // - `rooms` maps positions to { cleared, moves, portal, barren }, with the trainee's moves
    //   there, whether a portal opened, and whether there was no loot.
    // - `spent` is how much loot the levels so far have taken.
    // - `trip` lists the rooms cleared since the trainee left town, and `journey` is
    //   where they are, or null in town.
    // - `fallen` lists where trips were lost.
    // - `grave` is the last of those, as { line, rooms }, if there were rooms to lose.
    // - `best` is the most rooms brought home at once.
    // - `replies` caches predictions for this level.
    const fresh = { version: 2, level: 1, rooms: {}, trip: [], journey: null, fallen: [], grave: null, best: 0, spent: 0, replies: {} }
    const saved = JSON.parse(storage.getItem(this.storageKey) ?? '{}')
    this.state = { ...fresh, ...(saved.version || !saved.level ? saved : modernize(saved)) }
    // Levels were not always paid for with loot.
    if (saved.level > 1 && saved.spent === undefined) this.state.spent = this.hoard.length
  }

  get level() { return levelInfo(this.state.level) }
  get journey() { return this.state.journey }
  get best() { return this.state.best }
  // Where rooms can be won back, as { line, loot, count }, or null. `loot` are the rooms.
  get grave() {
    const { grave } = this.state
    const loot = grave && this.#roomsOf(grave.rooms)
    return grave && { line: grave.line, loot, count: loot.length }
  }
  get wayToGrave() {
    let key = START
    return new Set(this.state.grave?.line.map(uci => (key = applyUci(key, uci).key)))
  }
  // The rooms that were cleared on this trip, and those from before.
  get loot() { return this.#roomsOf(this.state.trip) }
  get hoard() {
    const trip = new Set(this.state.trip)
    return this.#roomsOf(Object.keys(this.state.rooms).filter(key => this.isCleared(key) && !trip.has(key)))
  }
  get carried() { return this.loot.length }
  // The loot of this level: how much is home, how much is on the way, and how much it takes.
  get progress() { return { home: this.hoard.length - this.state.spent, carried: this.carried, goal: this.goal } }

  isCleared(key) { return !!this.state.rooms[key]?.cleared }
  hasPortal(key) { return !!this.state.rooms[key]?.portal }
  // Whether loot lies in the last room on a way, given by its positions.
  hasLoot(way) {
    const room = way.at(-1)
    return !this.isCleared(room) && !this.grave?.loot.includes(room) && !way.some(key => this.hasPortal(key))
  }

  // Erases what is stored. A new Dungeon then starts at the first level.
  forget() { this.storage.removeItem(this.storageKey) }

  // The rooms of this level, nested as { uci, key, state, fallen, share, answers, final,
  // rooms }, each entered by the move `uci`.
  // - A room with `rooms` beyond it is a wing. They are the trainee's `answers` there,
  //   or the opponent's open doors.
  // - `final` marks a room with an answer that leaves the opponent no doors.
  // - `share` is the chance of a door opening, once the trainee is there. Answers have 1.
  // - `state` is 'cleared', 'entered' or 'dark'.
  // - `fallen` tells whether a trip was lost there.
  async plan() {
    const plan = await this.#wing([], START, 1)
    this.#save()
    return plan
  }

  // Remembers the rooms on the way to a place.
  enter(history) {
    const { rooms } = this.state
    keysOf(history).slice(0, RECORDED_PLIES + 1).forEach((key, i) => {
      const room = (rooms[key] ??= { cleared: false, moves: [] })
      const move = history[i]?.uci
      if (move && turnOf(key) === this.color && !room.moves.includes(move)) room.moves.push(move)
    })
    this.#save()
  }

  // Clears the rooms on the way to a place, which may have a portal. Returns how much loot
  // that was lost before came back by reaching a grave.
  clear(history, hasPortal = false) {
    this.enter(history)
    const { state } = this
    const here = state.rooms[keysOf(history).at(-1)]
    if (hasPortal && here && !here.cleared) here.portal = true
    let isBarren = false
    for (const key of keysOf(history)) {
      isBarren ||= this.hasPortal(key)
      if (isBarren && !this.isCleared(key) && state.rooms[key]) state.rooms[key].barren = true
    }
    const passed = new Set(keysOf(history))
    const place = [...this.wayToGrave].at(-1)
    const regained = passed.has(place) ? state.grave.rooms : []
    if (regained.length) state.grave = null
    for (const key of new Set([...passed, ...regained])) {
      if (!state.rooms[key] || this.isCleared(key)) continue
      state.rooms[key].cleared = true
      state.trip.push(key)
    }
    state.fallen = state.fallen.filter(key => !passed.has(key))
    this.#save()
    return this.#roomsOf(regained).length
  }

  saveJourney(journey) {
    this.state.journey = journey
    this.#save()
  }

  // Ends a trip in town. Resolves to { banked, loot, isRecord, rose }: how much loot came
  // home, and from which rooms, whether that is the most so far, and whether it opened the next level.
  async goHome() {
    const { loot, carried: banked } = this
    const isRecord = banked > this.best
    this.state.best = Math.max(banked, this.best)
    this.#endTrip()
    const rose = this.progress.home >= this.goal
    if (rose) Object.assign(this.state, { level: this.state.level + 1, spent: this.state.spent + this.goal, replies: {} })
    this.#save()
    return { banked, loot, isRecord, rose }
  }

  // Loses a trip at the end of a line. Resolves to { lost, loot }: how many rooms went
  // with it, and which.
  async die(history) {
    const { loot, carried: lost } = this
    this.state.grave = lost ? { line: history.map(h => h.uci), rooms: this.state.trip } : null
    for (const key of this.state.trip) this.state.rooms[key].cleared = false
    const place = keysOf(history).at(-1)
    if (place !== START && !this.state.fallen.includes(place)) this.state.fallen.push(place)
    this.#endTrip()
    this.#save()
    return { lost, loot }
  }

  #endTrip() { Object.assign(this.state, { trip: [], journey: null }) }
  // Those of some positions that are rooms with loot. Rooms are where the trainee is to move,
  // outside of town.
  #roomsOf(keys) { return keys.filter(key => key !== START && turnOf(key) === this.color && !this.state.rooms[key]?.barren) }

  // The opponent of this level, as a style.
  style = async history => {
    const line = history.map(h => h.uci)
    const key = keysOf(history).at(-1)
    const reach = await this.#reach(history)
    const doors = await this.#doors(line, key, reach)
    if (!doors.length) {
      const moves = await this.predict(this.level.rating, line)
      return Object.entries(moves).map(([uci, weight]) => ({ uci, weight }))
    }
    return Promise.all(doors.map(async ([uci, p]) => {
      const cleared = clearanceOf(await this.#wing([...line, uci], applyUci(key, uci).key, reach * p))
      return { uci, weight: p * (1 - (1 - REVISIT) * cleared) }
    }))
  }

  // The plan from a position on, reached with chance `reach`.
  async #wing(line, key, reach, share = 1) {
    const { rooms, fallen } = this.state
    const room = rooms[key]
    const answers = turnOf(key) === this.color
    const wing = {
      uci: line.at(-1) ?? null, key, share, answers, final: false, rooms: [], fallen: fallen.includes(key),
      state: room?.cleared ? 'cleared' : room ? 'entered' : 'dark',
    }
    const entrance = key === START && !answers
    if (!(room || entrance) || line.length >= RECORDED_PLIES) return wing
    const beyond = (uci, chance, part) => this.#wing([...line, uci], applyUci(key, uci).key, chance, part)
    if (answers) {
      const rooms = await Promise.all(room.moves.map(uci => beyond(uci, reach, 1)))
      wing.final = rooms.some(r => !r.rooms.length)
      if (!wing.final || rooms.some(r => r.rooms.length)) wing.rooms = rooms
      return wing
    }
    const doors = await this.#doors(line, key, reach)
    const total = doors.reduce((sum, [, p]) => sum + p, 0)
    wing.rooms = await Promise.all(doors.map(([uci, p]) => beyond(uci, reach * p, p / total)))
    return wing
  }

  async #doors(line, key, reach) {
    const { cutoff } = this.level
    return reach < cutoff ? [] : (await this.#replies(line, key)).filter(([, p]) => p * reach >= cutoff)
  }

  // The replies that could ever be open at this level, as [uci, probability].
  async #replies(line, key) {
    const { replies } = this.state
    if (!replies[key]) {
      const { rating, cutoff } = this.level
      const moves = Object.entries(await this.predict(rating, line))
      replies[key] = moves.filter(([, p]) => p >= cutoff).map(([uci, p]) => [uci, Number(p.toFixed(4))])
    }
    return replies[key]
  }

  async #reach(history) {
    let reach = 1
    for (const [i, { from, uci }] of history.entries()) {
      if (turnOf(from) === this.color) continue
      const doors = await this.#doors(history.slice(0, i).map(h => h.uci), from, reach)
      reach *= doors.find(([move]) => move === uci)?.[1] ?? 0
    }
    return reach
  }

  #save() { this.storage.setItem(this.storageKey, JSON.stringify(this.state)) }
}

// Rooms used to be cleared by winning a game there.
function modernize({ level, rooms }) {
  const cleared = Object.entries(rooms ?? {}).map(([key, { won, moves }]) => [key, { cleared: won, moves }])
  return { level, rooms: Object.fromEntries(cleared) }
}
