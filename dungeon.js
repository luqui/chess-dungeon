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

const keysAlong = line => {
  let key = START
  return line.map(uci => (key = applyUci(key, uci).key))
}
const keysOf = history => [START, ...history.map(h => h.key)]

// The dungeon as it is by the gate of one colour: the rooms that the colour can meet, and
// which of them the trainee has cleared. The `quest` is common to both gates. `predict`
// maps a rating and the moves so far to { uci: probability }.
//
// The trainee earns loot by good moves. Rooms are cleared by the rules in expedition.js, and only stay
// cleared once the trainee is home. If they die, the loot of the trip lies in a grave there.
// Whoever reaches that place takes all of it. Until then it stays there, even if its moves are
// played again, or the trainee dies elsewhere.
//
// A door is an opponent's reply. It is open when the opponent leads
// there with a chance of at least their cutoff, given the trainee's moves.
//
// A room that is not cleared gives its loot, if it holds any, unless there was a portal there or
// on the way: nothing is learned by winning a won game.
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
  // Where loot can be picked up, as { line, loot, count }. `loot` are its elos.
  get graves() {
    return this.quest.state.graves.filter(({ color }) => color === this.color)
      .map(({ line, elos }) => ({ line, loot: elos, count: elos.length }))
  }
  // The places on the way to graves, mapped to how many moves away the nearest is.
  get waysToGraves() {
    const ways = new Map()
    for (const { line } of this.graves) {
      keysAlong(line).forEach((key, i) => ways.set(key, Math.min(ways.get(key) ?? Infinity, line.length - 1 - i)))
    }
    return ways
  }
  get #trip() { return new Set(this.quest.away === this.color ? this.quest.state.trip : []) }

  isCleared(key) { return !!this.side.rooms[key]?.cleared }
  hasPortal(key) { return !!this.side.rooms[key]?.portal }
  // Whether moves from a place earn elos. They do not from a portal on.
  pays(history) { return !keysOf(history).some(key => this.hasPortal(key)) }

  // The rooms that the opponent leads to, nested as { uci, key, state, fallen, share, answers, final,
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

  // What the moves from a place deserve, as { uci: merit }, or null if nobody has graded them.
  merits(key) { return this.side.merits[key] ?? null }

  // Whether the moves from a place were graded for the trainee's strength now.
  isGraded(key) { return !!this.merits(key) && this.side.gradedFor[key] === this.quest.strength }

  // Grades the moves from a place for a strength. The first grades for it stay, so that a move
  // is paid as it was announced.
  appraise(key, { merits, best = [] }, strength = this.quest.strength) {
    if (this.merits(key) && this.side.gradedFor[key] === strength) return
    this.side.merits[key] = merits
    this.side.best[key] = best
    this.side.gradedFor[key] = strength
    this.quest.save()
  }

  // Whether a move was graded as tied for best.
  isBest(key, uci) { return !!this.side.best[key]?.includes(uci) }

  // The moves from a place that would pay if they were played now, as { uci: merit }, as far as is known.
  offers(history) {
    if (!this.pays(history)) return {}
    const key = keysOf(history).at(-1)
    return Object.fromEntries(Object.entries(this.merits(key) ?? {}).filter(([, merit]) => this.quest.unearned(key, merit).length))
  }

  // Pays for a move from a place, if it is on offer. Returns { merit, isBest, times, count },
  // with how many elos it earns, and by what multiplier.
  earn(history, uci) {
    this.quest.setOut(this.color)
    const merit = this.offers(history)[uci] ?? 0
    const key = keysOf(history).at(-1)
    const { multiplier: times } = this.quest
    return { merit, isBest: this.isBest(key, uci), times, count: this.quest.earn(key, merit) }
  }

  // The moves from a place that the trainee has refuted, and that did not prove sound since.
  refuted(key) { return this.side.refuted[key] ?? [] }

  refute(key, uci) { this.#setRefuted(key, [...new Set([...this.refuted(key), uci])]) }

  absolve(key, uci) { if (this.refuted(key).includes(uci)) this.#setRefuted(key, this.refuted(key).filter(move => move !== uci)) }

  #setRefuted(key, moves) {
    this.side.refuted[key] = moves
    this.quest.save()
  }

  // Comes to a place, which may have a portal, and picks up the loot of the graves on the way.
  // Returns how much that is.
  reach(history, hasPortal = false) {
    const { side, quest: { state } } = this
    this.quest.setOut(this.color)
    this.enter(history)
    const trip = this.#trip
    const way = keysOf(history).filter(key => side.rooms[key])
    const isNew = key => !this.isCleared(key) && !trip.has(key)
    const here = way.at(-1)
    if (hasPortal && isNew(here)) side.rooms[here].portal = true
    const isReached = ({ color, line }) => color === this.color && way.includes(keysAlong(line).at(-1))
    const reached = state.graves.filter(isReached)
    state.graves = state.graves.filter(grave => !isReached(grave))
    state.trip = [...new Set([...trip, ...way.filter(isNew), ...reached.flatMap(({ rooms }) => rooms)])]
    for (const key of reached.flatMap(({ rooms }) => rooms)) side.rooms[key].cleared = true
    const regained = reached.flatMap(({ elos }) => elos)
    state.purse.push(...regained)
    this.quest.save()
    return regained.length
  }

  // Clears a place, and comes there, as reach() does.
  clear(history, hasPortal = false) {
    const { side } = this
    const regained = this.reach(history, hasPortal)
    const here = keysOf(history).at(-1)
    if (side.rooms[here]) side.rooms[here].cleared = true
    side.fallen = side.fallen.filter(key => key !== here)
    this.quest.save()
    return regained
  }

  saveJourney(journey) {
    this.quest.setOut(this.color)
    this.quest.state.journey = journey
    this.quest.save()
  }

  // Loses a trip at the end of a line. Resolves to { lost, elos }: how much loot went with
  // it, and which elos.
  async die(history) {
    const { quest, side } = this
    const { carried: lost } = quest
    const { trip, purse, graves } = quest.state
    const rooms = trip.filter(key => this.isCleared(key))
    if (lost) graves.push({ color: this.color, line: history.map(h => h.uci), rooms, elos: purse })
    for (const key of trip) side.rooms[key].cleared = false
    const place = keysOf(history).at(-1)
    if (place !== START && !side.fallen.includes(place)) side.fallen.push(place)
    quest.endTrip()
    quest.save()
    return { lost, elos: purse }
  }

  // What the opponent is likely to answer at a place, however rarely the game gets there, as [{ uci, weight }].
  async likelyReplies(history) {
    const replies = await this.#replies(history.map(h => h.uci), keysOf(history).at(-1))
    return replies.map(([uci, weight]) => ({ uci, weight }))
  }

  // The opponent, as a style.
  style = async history => {
    const line = history.map(h => h.uci)
    const key = keysOf(history).at(-1)
    const reach = await this.#reach(history)
    const doors = await this.#doors(line, key, reach)
    if (!doors.length) {
      const moves = await this.predict(this.quest.strength, line)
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
    const { cutoff } = this.quest.opponent
    return reach < cutoff ? [] : (await this.#replies(line, key)).filter(([, p]) => p * reach >= cutoff)
  }

  // The replies that this opponent could ever open, as [uci, probability].
  async #replies(line, key) {
    const { rating, cutoff } = this.quest.opponent
    if (this.side.repliesFor !== rating) Object.assign(this.side, { replies: {}, repliesFor: rating })
    const { replies } = this.side
    if (!replies[key]) {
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
