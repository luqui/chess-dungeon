import { START, applyUci, boardAt } from './book.js'
import { squarify } from './squarify.js'

const WORLD = { x: 0, y: 0, width: 3, height: 1 }
// The part of a wing for all the moves that the book leaves out.
const UNCHARTED = 0.08
const WALL = 0.02
// Wings tend to be this much wider than high, since they are seen on wide panels.
const LANDSCAPE = 1.9

function divide(weights, { x, y, width, height }) {
  return squarify(weights, { x: 0, y, width: width / LANDSCAPE, height })
    .map(b => inset({ ...b, x: x + b.x * LANDSCAPE, width: b.width * LANDSCAPE }))
}

function inset({ x, y, width, height }) {
  const wall = WALL * Math.min(width, height)
  return { x: x + wall, y: y + wall, width: width - 2 * wall, height: height - 2 * wall }
}

// Every line of chess has a wing in the atlas: { uci, key, box, wings }. It lies inside
// the wing of the line before its last move, and moves played more often have more
// room. The atlas depends on the book alone, so nothing in it ever moves.
export class Atlas {
  constructor(book) {
    this.book = book
    this.root = { uci: null, key: START, box: WORLD, wings: null }
  }

  // Works out the wings directly inside one. `uncharted` is a wing without a move,
  // around those of the moves that the book leaves out.
  open(wing) {
    if (wing.wings) return wing.wings
    const inside = (moves, weights) => divide(weights, wing.box)
      .map((box, i) => ({ ...moves[i], from: wing.key, box, wings: null }))
    if (wing.uncharted) {
      const known = new Set(this.book.theory(wing.key).map(m => m.uci))
      const others = boardAt(wing.key).moves({ verbose: true }).map(m => m.lan).filter(uci => !known.has(uci)).sort()
      return (wing.wings = inside(others.map(uci => ({ uci })), others.map(() => 1)))
    }
    wing.key ??= applyUci(wing.from, wing.uci).key
    const theory = this.book.theory(wing.key)
    const games = theory.reduce((sum, m) => sum + m.games, 0)
    const rest = { uci: null, uncharted: true, key: wing.key }
    return (wing.wings = inside([...theory.map(({ uci }) => ({ uci })), rest],
      [...theory.map(m => m.games), games ? games * UNCHARTED / (1 - UNCHARTED) : 1]))
  }

  // The wing for a move from another wing.
  enter(wing, uci) {
    const wings = this.open(wing)
    const next = wings.find(w => w.uci === uci) ?? this.open(wings.at(-1)).find(w => w.uci === uci)
    next.key ??= applyUci(next.from, uci).key
    return next
  }

  find(line) { return line.reduce((wing, uci) => this.enter(wing, uci), this.root) }
}
