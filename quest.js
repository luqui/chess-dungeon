import { historyOf, isMate, other, positionAfter } from './book.js'
import { dropped, multiplierOf, raised } from './combo.js'
import { levelInfo, opponentAt } from './levels.js'
import { RULES, elosFor, timesOver } from './merit.js'
import { KEY, KEYS, positionsOf, readSaved } from './saved.js'

// How many elos, brought home, open the next level. The ratings of levels are as far apart.
export const GOAL = 100
// Strength goes in steps of so many elos, so that what is known for one lasts for some moves.
// It only has to keep a long run from being played against opponents who are far too weak.
const STRENGTH_STEP = 100
// How many hearts the trainee sets out with.
export const HEARTS = 5

// What is only known by one number of the rules.
const ungraded = () => ({ replies: {}, repliesFor: null, merits: {}, best: {}, gradedFor: {} })
const untouched = () => ({ rooms: {}, refuted: {}, doors: {}, ...ungraded() })

// What the trainee has achieved in the dungeon, by whichever gate they went in. There is
// one of them, so they are on one trip at a time, and have one level.
//
// Loot is counted in elos, which are earned by moves. Each has a name, and is in one place: in
// the `hoard` at home, in the `purse` of the trainee, or in a grave.
export class Quest {
  constructor(storage, { goal = GOAL } = {}) {
    Object.assign(this, { storage, goal })
    // - `spent` is how much loot the levels so far have taken.
    // - `best` is the most loot brought home at once.
    // - `away` is the colour that the trainee is on a trip as, or null in town. `trip` lists
    //   the rooms it came to that were not cleared, and `journey` is where they are.
    // - `hearts` is how many are left on this trip. They are all back in town.
    // - `points` are those of the multiplier, as in combo.js. Each trip starts without any.
    // - `graves` are where trips were lost with loot that is still there, which is never at a checkmate, as
    //   { color, line, rooms, elos }. The `rooms` are those that were cleared on the trip.
    // - `sides` has what the trainee knows as each colour: `rooms` maps positions to
    //   { cleared, portal }, where `portal` tells whether one opened there, and `refuted` maps them to
    //   the moves that were refuted there. `doors` maps them to the moves that the hall there had doors for when
    //   it was `first` seen, and to those `added` since, in turn. By the `rules` with that number, `replies` caches predictions
    //   for the strength `repliesFor`. `merits` maps positions to what the moves there deserve, as
    //   { uci: merit }, `best` to those tied for best, and `gradedFor` to the strength that this holds for.
    this.state = {
      level: 1, spent: 0, best: 0, away: null, trip: [], journey: null, hearts: HEARTS, points: 0,
      hoard: [], purse: [], graves: [], sides: { w: untouched(), b: untouched() }, ...readSaved(storage),
    }
    for (const [color, side] of Object.entries(this.state.sides)) this.state.sides[color] = { ...untouched(), ...side }
    if (this.state.rules !== RULES) for (const side of Object.values(this.state.sides)) Object.assign(side, ungraded())
    this.state.rules = RULES
    this.state.graves = this.state.graves.filter(({ line }) => !isMate(positionAfter(historyOf(line))))
  }

  get level() { return levelInfo(this.state.level) }
  get best() { return this.state.best }
  get hearts() { return this.state.hearts }
  get points() { return this.state.points }
  get multiplier() { return multiplierOf(this.points) }
  get positions() { return positionsOf(this.state.sides) }
  get away() { return this.state.away }
  // The elos on the way home, and those at home that count for this level.
  get purse() { return this.state.purse }
  get hoard() { return this.state.hoard.slice(this.state.spent) }
  get carried() { return this.purse.length }
  // The loot of this level: how much is home, how much is on the way, and how much it takes.
  get progress() { return { home: this.hoard.length, carried: this.carried, goal: this.goal } }

  // What the trainee is rated: as the first opponent, and one more for each elo brought home.
  get rating() { return levelInfo(1).rating + (this.state.level - 1) * this.goal + this.progress.home }

  // What they would be rated with all that they carry.
  get promise() { return this.rating + this.carried }

  // The rating that all in the dungeon goes by: how the opponent plays, which ground is
  // dangerous, what moves merit, and which of them are hinted at.
  get strength() { return Math.round(this.promise / STRENGTH_STEP) * STRENGTH_STEP }
  get opponent() { return opponentAt(this.strength) }

  side(color) { return this.state.sides[color] }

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

  // Lowers the multiplier for a mistake. Returns whether there was any to lose.
  stumble() {
    const before = this.multiplier
    this.state.points = dropped(this.points)
    this.save()
    return this.multiplier < before
  }

  // Which elos of a merit at a position were never earned.
  unearned(key, merit) {
    const { hoard, purse, graves } = this.state
    const isIn = elo => hoard.includes(elo) || purse.includes(elo) || graves.some(({ elos }) => elos.includes(elo))
    return elosFor(key, merit).filter(elo => !isIn(elo))
  }

  // Puts the elos of a move from a position in the purse, unless they were earned before, wherever
  // they are now. Each is paid as many times over as the multiplier says, and then raises it by a point.
  // Returns how many elos that makes.
  earn(key, merit) {
    const fresh = this.unearned(key, merit)
    const paid = fresh.flatMap(elo => timesOver(elo, this.multiplier))
    this.state.purse.push(...paid)
    this.state.points = raised(this.points, fresh.length)
    this.save()
    return paid.length
  }

  // Ends a trip in town. Returns { banked, elos, isRecord, rose }: how much loot came
  // home, which elos, whether that is the most so far, and whether it opened the next level, or several.
  goHome() {
    const { carried: banked, purse: elos } = this
    const isRecord = banked > this.best
    this.state.best = Math.max(banked, this.best)
    this.state.hoard.push(...elos)
    this.endTrip()
    const levels = Math.floor(this.progress.home / this.goal)
    const rose = levels > 0
    if (rose) {
      this.state.spent += levels * this.goal
      this.putOn(this.state.level + levels)
    }
    this.save()
    return { banked, elos, isRecord, rose }
  }

  // Puts the trainee on a level, whatever they have earned. They keep all that they have.
  putOn(level) {
    this.state.level = level
    this.save()
  }

  endTrip() { Object.assign(this.state, { away: null, trip: [], purse: [], journey: null, hearts: HEARTS, points: 0 }) }

  save() { this.storage.setItem(KEY, JSON.stringify(this.state)) }

  // Erases what is stored. A new Quest then starts at the first level.
  forget() { KEYS.forEach(key => this.storage.removeItem(key)) }
}
