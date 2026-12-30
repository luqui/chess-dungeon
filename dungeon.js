import { START, applyUci, historyOf, isMate, positionAfter, turnOf } from './book.js'

// How likely a cleared door is to be opened again, next to one that is not.
const REVISIT = 0.25

const keysAlong = line => historyOf(line).map(({ key }) => key)
const keysOf = history => [START, ...history.map(h => h.key)]

// The dungeon as it is by the gate of one colour: the rooms that the colour can meet, and
// which of them the trainee has cleared. The `quest` is common to both gates. `predict`
// maps a rating and the moves so far to { uci: probability }.
//
// The trainee earns loot by good moves. Rooms are cleared by the rules in expedition.js, and only stay
// cleared once the trainee is home. If they die, the loot of the trip lies in a grave there.
// Whoever reaches that place takes all of it. Until then it stays there, even if its moves are
// played again, or the trainee dies elsewhere. Checkmate destroys it, since nobody can come back there.
//
// A door is an opponent's reply. It is open when the opponent leads
// there with a chance of at least their cutoff, given the trainee's moves.
//
// A room that is not cleared gives its loot, if it holds any, unless there was a portal there or
// on the way: nothing is learned by winning a won game.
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

  // Remembers the rooms on the way to a place.
  enter(history) {
    const { rooms } = this.side
    for (const key of keysOf(history)) rooms[key] ??= { cleared: false }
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

  // The moves from a place that were graded as tied for best.
  best(key) { return this.side.best[key] ?? [] }

  isBest(key, uci) { return this.best(key).includes(uci) }

  // The moves from a place that would pay if they were played now, as { uci: merit }, as far as is known.
  offers(history) {
    if (!this.pays(history)) return {}
    const key = positionAfter(history)
    return Object.fromEntries(Object.entries(this.merits(key) ?? {}).filter(([, merit]) => this.quest.unearned(key, merit).length))
  }

  // Pays for a move from a place, if it is on offer. Returns { merit, isBest, times, count },
  // with how many elos it earns, and by what multiplier.
  earn(history, uci) {
    this.quest.setOut(this.color)
    const merit = this.offers(history)[uci] ?? 0
    const key = positionAfter(history)
    const { multiplier: times } = this.quest
    return { merit, isBest: this.isBest(key, uci), times, count: this.quest.earn(key, merit) }
  }

  // The moves from a place that the trainee has refuted, and that did not prove sound since.
  refuted(key) { return this.side.refuted[key] ?? [] }

  refute(key, uci) { this.#setRefuted(key, [...new Set([...this.refuted(key), uci])]) }

  absolve(key, uci) { if (this.refuted(key).includes(uci)) this.#setRefuted(key, this.refuted(key).filter(move => move !== uci)) }

  // The doors that the hall at a place was seen with, as { first, added }.
  doorsSeen(key) { return this.side.doors[key] ?? { first: [], added: [] } }

  // Remembers the doors of a hall, from left to right. What was not there before is an addition.
  seeDoors(key, ucis) {
    const { first, added } = this.doorsSeen(key)
    const fresh = ucis.filter(uci => !first.includes(uci) && !added.includes(uci))
    if (!fresh.length) return
    this.side.doors[key] = first.length ? { first, added: [...added, ...fresh] } : { first: fresh, added }
    this.quest.save()
  }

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
    const way = keysOf(history)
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
    const here = positionAfter(history)
    side.rooms[here].cleared = true
    this.quest.save()
    return regained
  }

  saveJourney(journey) {
    this.quest.setOut(this.color)
    this.quest.state.journey = journey
    this.quest.save()
  }

  // Loses a trip at the end of a line. Returns { lost, elos, isGone }: how much loot went with
  // it, which elos, and whether they are gone for good.
  die(history) {
    const { quest, side } = this
    const { carried: lost } = quest
    const { trip, purse, graves } = quest.state
    const rooms = trip.filter(key => this.isCleared(key))
    const isGone = isMate(positionAfter(history))
    if (lost && !isGone) graves.push({ color: this.color, line: history.map(h => h.uci), rooms, elos: purse })
    for (const key of trip) side.rooms[key].cleared = false
    quest.endTrip()
    quest.save()
    return { lost, elos: purse, isGone }
  }

  // The opponent, as a style.
  style = async history => {
    const line = history.map(h => h.uci)
    const key = positionAfter(history)
    const reach = await this.#reach(history)
    const doors = await this.#doors(line, key, reach)
    if (!doors.length) {
      const moves = await this.predict(this.quest.strength, line)
      return Object.entries(moves).map(([uci, weight]) => ({ uci, weight }))
    }
    return doors.map(([uci, p]) => ({ uci, weight: this.isCleared(applyUci(key, uci).key) ? p * REVISIT : p }))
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
