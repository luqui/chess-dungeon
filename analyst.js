import { applyUci, boardAt, historyOf, other, positionAfter } from './book.js'
import { MATE_CP } from './engine.js'
import { GOOD, bestOf, meritOf } from './merit.js'

const LINES = 6
const ORDINARY_MOVES = 4
// The share of what people play that is looked into.
const LIKELY = 0.97
// The share of players who must miss every move that holds for it to be hard to find.
const HARD = 0.5

// The chance of a move whose eval does not hold.
const chanceOfSlip = (moves, holds) => moves.reduce((sum, move) => sum + (holds(move) ? 0 : move.chance), 0)

const after = line => positionAfter(historyOf(line))

function passed(key) {
  const [placement, turn, castling] = key.split(' ')
  return [placement, other(turn), castling, '-'].join(' ')
}

// Answers questions about positions, from the book where it can and the engine
// where it must. All evals are for the side to move.
//
// Every verdict rests on the value of a position, and a move is worth what the
// position after it is worth. So a verdict does not change once the reply is played.
export class Analyst {
  #known

  // `predict` maps a rating and the moves so far to how likely people are to play each move: { uci: probability }.
  constructor(book, engine, { nodes = 200000, predict = null } = {}, known = { values: new Map(), lines: new Map(), moves: new Map(), likely: new Map() }) {
    Object.assign(this, { book, engine, nodes, predict })
    this.#known = known
  }

  // One who knows and learns the same, but whose searches give way to all others.
  get idle() {
    const { book, engine, nodes, predict } = this
    return new Analyst(book, { grade: (key, options) => engine.grade(key, { ...options, isIdle: true }) }, { nodes, predict }, this.#known)
  }

  // The eval of a position, and the move that earns it.
  #value(key) {
    if (!this.#known.values.has(key)) this.#known.values.set(key, this.#known.moves.get(key)?.then(([best]) => best) ?? this.#appraise(key, this.nodes))
    return this.#known.values.get(key)
  }

  async #appraise(key, nodes) {
    const board = boardAt(key)
    if (board.isGameOver()) return { uci: null, cp: board.isCheckmate() ? -MATE_CP : 0 }
    const known = this.book.moves(key)
    if (known.length) return known.reduce((a, b) => (b.cp > a.cp ? b : a))
    return (await this.#search(key, { lines: 1, nodes }))[0]
  }

  // The best few moves, best first.
  lines(key) {
    if (!this.#known.lines.has(key)) this.#known.lines.set(key, this.#search(key, { lines: LINES, nodes: this.nodes }))
    return this.#known.lines.get(key)
  }

  // All moves that are graded in the book, or all there are. They are searched at once, so that
  // their evals can be compared.
  #allMoves(key) {
    const known = this.book.moves(key)
    if (known.length) return known
    if (!this.#known.moves.has(key)) this.#known.moves.set(key, this.#search(key, { lines: boardAt(key).moves().length, nodes: 2 * this.nodes }))
    return this.#known.moves.get(key)
  }

  // Grades the moves from a place among players with a rating, as { merits, best }. The `merits` are what
  // they deserve, as meritOf() tells, by their names. Those left out deserve nothing. Book moves are known
  // and not found, so they are good at most. The `best` are the names of those tied for best.
  async grades(line, rating, advantage) {
    const key = after(line)
    const [moves, chances] = await Promise.all([this.#allMoves(key), this.predict(rating, line)])
    const merits = moves.map(({ uci }) => [uci, Math.min(meritOf(uci, moves, chances, advantage), this.#isTheory(key, uci) ? GOOD : Infinity)])
    return { merits: Object.fromEntries(merits.filter(([, merit]) => merit)), best: bestOf(moves) }
  }

  async best(key) { return (await this.#value(key)).cp }

  async judge(key, uci) {
    const cp = -(await this.#value(applyUci(key, uci).key)).cp
    return { cp, best: Math.max(cp, await this.best(key)), isTheory: this.#isTheory(key, uci) }
  }

  #isTheory(key, uci) { return this.book.theory(key).some(m => m.uci === uci) }

  // A closer look at some moves, best first.
  async #compare(key, ucis) {
    const moves = []
    for (const uci of new Set(ucis)) {
      moves.push({ uci, cp: -(await this.#appraise(applyUci(key, uci).key, 2 * this.nodes)).cp })
    }
    return moves.sort((a, b) => b.cp - a.cp)
  }

  // A closer look at one move against the best one.
  async confirm(key, uci) {
    const moves = await this.#compare(key, [(await this.#value(key)).uci, uci])
    return { cp: moves.find(m => m.uci === uci).cp, best: moves[0].cp, bestUci: moves[0].uci, isTheory: this.#isTheory(key, uci) }
  }

  // Whether the side to move could play any ordinary move, or even pass, and still have
  // an eval that `holds`.
  async survives(key, holds) {
    if (boardAt(key).inCheck() || !holds(-(await this.best(passed(key))))) return false
    return holds((await this.lines(key)).slice(0, ORDINARY_MOVES).at(-1).cp)
  }

  // The chance that someone with a rating plays a move, outside the book, whose eval does not hold, as
  // `holds(cp, best)` tells. It looks into all moves at once where nothing is known yet, so that what is
  // asked of the place next needs no search.
  async slips(line, holds, rating) {
    const key = after(line)
    if (!this.#known.values.has(key)) this.#allMoves(key)
    const [likely, { cp: best }] = await Promise.all([this.#likelyMoves(line, rating), this.#value(key)])
    return chanceOfSlip(likely, ({ cp }) => holds(cp, best))
  }

  // The best move, if it keeps at least `hold` and most players with a rating would find no move
  // that does. Otherwise null.
  async hint(line, hold, rating) {
    const { uci, cp } = await this.#value(after(line))
    if (cp < hold) return null
    const likely = await this.#likelyMoves(line, rating)
    return chanceOfSlip(likely, move => move.uci === uci || move.cp >= hold) > HARD ? uci : null
  }

  // What players with a rating are likely to play outside the book, as [{ uci, chance, cp }].
  #likelyMoves(line, rating) {
    const id = [rating, ...line].join(' ')
    if (!this.#known.likely.has(id)) this.#known.likely.set(id, this.predict(rating, line).then(chances => this.#gradeLikely(line, chances)))
    return this.#known.likely.get(id)
  }

  async #gradeLikely(line, chances) {
    const key = after(line)
    const likely = []
    let seen = 0
    for (const [uci, chance] of Object.entries(chances).sort((a, b) => b[1] - a[1])) {
      if (seen > LIKELY) break
      seen += chance
      if (!this.#isTheory(key, uci)) likely.push({ uci, chance })
    }
    if (!likely.length) return []
    const moves = await (this.#known.moves.get(key) ?? this.#search(key, { lines: likely.length, nodes: this.nodes, only: likely.map(m => m.uci) }))
    return likely.map(move => ({ ...move, cp: moves.find(({ uci }) => uci === move.uci).cp }))
  }

  // An advantage of `cp` is stable when it survives.
  isStable(key, cp) { return this.survives(key, reached => reached >= cp) }

  async #search(key, options) {
    const evals = await this.engine.grade(key, { ...options, nodes: Math.round(options.nodes) })
    return Object.entries(evals).map(([uci, cp]) => ({ uci, cp })).sort((a, b) => b.cp - a.cp)
  }
}
