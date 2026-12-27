import { START, applyUci, turnOf } from './book.js'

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

// The dungeon as it is by the gate of one colour: the rooms that the colour can meet, and
// which of them the trainee has cleared. The `quest` is common to both gates. `predict`
// maps a rating and the moves so far to { uci: probability }.
//
// The trainee takes the loot of each room that they enter, but rooms are only cleared from
// stable ground, and only stay cleared once the trainee is home. If they die, the loot of the trip
// lies in a grave there. Whoever reaches that place takes all of it, but if they die first
// it is gone for good. Until then it stays in the grave, even if its rooms are entered again.
//
// A door is an opponent's reply. It is open when the opponent of the level leads
// there with a chance of at least the level's cutoff, given the trainee's moves.
//
// Each room that is not cleared gives one loot, unless there was a portal there or on the way:
// nothing is learned by winning a won game.
//
// Clearance has a meaning in terms of an opponent who only opens doors, against the
// best of the answers the trainee has given so far. In each room they stop with a chance
// of one half, or else go on until there are no doors. Clearance is the chance that
// they stop in a cleared room.
export class Dungeon {
  constructor(quest, color, predict) { Object.assign(this, { quest, color, predict }) }

  get side() { return this.quest.side(this.color) }
  // Where the trainee is, or null if they are not here.
  get journey() { return this.quest.away === this.color ? this.quest.state.journey : null }
  // Where loot can be won back, as { line, loot, count }, or null. `loot` are its rooms.
  get grave() {
    const { grave } = this.quest.state
    if (grave?.color !== this.color) return null
    const loot = this.quest.lootOf(this.color, grave.rooms)
    return { line: grave.line, loot, count: loot.length }
  }
  get #trip() { return new Set(this.quest.away === this.color ? this.quest.state.trip : []) }
  get wayToGrave() {
    let key = START
    return new Set(this.grave?.line.map(uci => (key = applyUci(key, uci).key)))
  }

  isCleared(key) { return !!this.side.rooms[key]?.cleared }
  hasPortal(key) { return !!this.side.rooms[key]?.portal }
  // Whether loot lies in the last room on a way, given by its positions.
  hasLoot(way) {
    const room = way.at(-1)
    return !this.isCleared(room) && !this.#trip.has(room) && !this.side.rooms[room]?.barren && !this.grave?.loot.includes(room) && !way.some(key => this.hasPortal(key))
  }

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
    this.quest.save()
    return plan
  }

  // Remembers the rooms on the way to a place.
  enter(history) {
    const { rooms } = this.side
    keysOf(history).slice(0, RECORDED_PLIES + 1).forEach((key, i) => {
      const room = (rooms[key] ??= { cleared: false, moves: [] })
      const move = history[i]?.uci
      if (move && turnOf(key) === this.color && !room.moves.includes(move)) room.moves.push(move)
    })
    this.quest.save()
  }

  // Takes the loot on the way to a place, which may have a portal. Returns how much of it was
  // lost before and came back by reaching a grave.
  take(history, hasPortal = false) {
    const { side, quest: { state } } = this
    this.quest.setOut(this.color)
    this.enter(history)
    const trip = this.#trip
    const way = keysOf(history).filter(key => side.rooms[key])
    const isNew = key => !this.isCleared(key) && !trip.has(key)
    const here = way.at(-1)
    if (hasPortal && isNew(here)) side.rooms[here].portal = true
    let isBarren = false
    for (const key of way) {
      isBarren ||= this.hasPortal(key)
      if (isBarren && isNew(key)) side.rooms[key].barren = true
    }
    const regained = way.includes([...this.wayToGrave].at(-1)) ? state.grave.rooms : []
    if (regained.length) state.grave = null
    state.trip = [...new Set([...trip, ...way.filter(isNew), ...regained])]
    this.quest.save()
    return this.quest.lootOf(this.color, regained).length
  }

  // Clears the rooms on the way to a place, and takes their loot, as take() does.
  clear(history, hasPortal = false) {
    const { side } = this
    const regained = this.take(history, hasPortal)
    const passed = new Set(keysOf(history))
    for (const key of passed) if (side.rooms[key]) side.rooms[key].cleared = true
    side.fallen = side.fallen.filter(key => !passed.has(key))
    this.quest.save()
    return regained
  }

  saveJourney(journey) {
    this.quest.setOut(this.color)
    this.quest.state.journey = journey
    this.quest.save()
  }

  // Loses a trip at the end of a line. Resolves to { lost, gone }: how much loot went
  // with it, and how much from an earlier trip is gone for good.
  async die(history) {
    const { quest, side } = this
    const { carried: lost } = quest
    const { trip, grave } = quest.state
    const forsaken = grave ? quest.lootOf(grave.color, grave.rooms) : []
    for (const key of grave?.rooms ?? []) quest.side(grave.color).rooms[key].cleared = false
    for (const key of forsaken) quest.side(grave.color).rooms[key].barren = true
    for (const key of trip) side.rooms[key].cleared = false
    quest.state.grave = lost ? { color: this.color, line: history.map(h => h.uci), rooms: trip } : null
    const place = keysOf(history).at(-1)
    if (place !== START && !side.fallen.includes(place)) side.fallen.push(place)
    quest.endTrip()
    quest.save()
    return { lost, gone: forsaken.length }
  }

  // The opponent of this level, as a style.
  style = async history => {
    const line = history.map(h => h.uci)
    const key = keysOf(history).at(-1)
    const reach = await this.#reach(history)
    const doors = await this.#doors(line, key, reach)
    if (!doors.length) {
      const moves = await this.predict(this.quest.level.rating, line)
      return Object.entries(moves).map(([uci, weight]) => ({ uci, weight }))
    }
    return Promise.all(doors.map(async ([uci, p]) => {
      const cleared = clearanceOf(await this.#wing([...line, uci], applyUci(key, uci).key, reach * p))
      return { uci, weight: p * (1 - (1 - REVISIT) * cleared) }
    }))
  }

  // The plan from a position on, reached with chance `reach`.
  async #wing(line, key, reach, share = 1) {
    const { rooms, fallen } = this.side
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
    const { cutoff } = this.quest.level
    return reach < cutoff ? [] : (await this.#replies(line, key)).filter(([, p]) => p * reach >= cutoff)
  }

  // The replies that could ever be open at this level, as [uci, probability].
  async #replies(line, key) {
    const { replies } = this.side
    if (!replies[key]) {
      const { rating, cutoff } = this.quest.level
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

}
