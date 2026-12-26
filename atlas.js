import { START, applyUci, boardAt } from './book.js'
import { inside, outside } from './camera.js'
import { randomFrom } from './chance.js'
import { partition } from './partition.js'

const SHAPE = 3
// The part of a wing for all the moves that the book leaves out.
const UNCHARTED = 0.08
const WALL = 0.02
// The least likely that a move outside the book counts as, so that it can be seen.
const UNLIKELY = 0.01
// Browsers may differ in the last digits of a guess, but not in the map.
const PRECISION = 0.001
// Wings tend to be this much wider than high, since they are seen on wide panels.
const LANDSCAPE = 1.9

// Divides a wing of some shape, in fractions of its size, with walls between the parts.
function divide(weights, shape, random) {
  return partition(weights, { x: 0, y: 0, width: shape / LANDSCAPE, height: 1 }, random).map(({ x, y, width, height }) => {
    const wall = WALL * Math.min(width * LANDSCAPE, height)
    const place = {
      x: (x * LANDSCAPE + wall) / shape, y: y + wall,
      width: (width * LANDSCAPE - 2 * wall) / shape, height: height - 2 * wall,
    }
    return { place, shape: place.width * shape / place.height }
  })
}

// Every line of chess has a wing in the atlas: { uci, key, parent, place, shape, wings }.
// - `place` is where it lies in its parent, in fractions of the parent's width and
//   height. Lines go too deep for coordinates that they could all share.
// - `shape` is its width relative to its height.
// - Moves played more often have more room.
//
// Outside the book, that is up to `guess`. It resolves the moves so far to { uci:
// probability }. Parts of the atlas are missing until it does. If it fails, or there is
// none, those moves have equal room. Nothing in the atlas ever moves.
export class Atlas {
  #asked = new Map()

  constructor(book, guess = null) {
    Object.assign(this, { book, guess })
    this.root = { uci: null, key: START, parent: null, place: null, shape: SHAPE, wings: null }
  }

  // Works out the wings directly inside one. `uncharted` is a wing without a move,
  // around those of the moves that the book leaves out. Gives null while those are missing.
  open(wing) {
    if (wing.wings) return wing.wings
    wing.key ??= applyUci(wing.parent.key, wing.uci).key
    const fill = (parts, weights) => (wing.wings = divide(weights, wing.shape, randomFrom(`${wing.uncharted ? 'uncharted ' : ''}${wing.key}`))
      .map((where, i) => ({ ...parts[i], ...where, parent: wing, wings: null })))
    const theory = this.book.theory(wing.key)
    if (wing.uncharted) {
      if (this.guess && !wing.likely) return this.#ask(wing)
      const known = new Set(theory.map(m => m.uci))
      const others = boardAt(wing.key).moves({ verbose: true }).map(m => m.lan).filter(uci => !known.has(uci)).sort()
      return fill(others.map(uci => ({ uci })), others.map(uci => Math.max(UNLIKELY, Math.round((wing.likely?.[uci] ?? 0) / PRECISION) * PRECISION)))
    }
    const games = theory.reduce((sum, m) => sum + m.games, 0)
    const rest = { uci: null, uncharted: true, key: wing.key }
    return fill([...theory.map(({ uci }) => ({ uci })), rest],
      [...theory.map(m => m.games), games ? games * UNCHARTED / (1 - UNCHARTED) : 1])
  }

  #ask(wing) {
    if (!this.#asked.has(wing)) {
      this.#asked.set(wing, this.guess(lineTo(wing)).catch(() => ({})).then(likely => {
        wing.likely = likely
        this.#asked.delete(wing)
      }))
    }
    return null
  }

  // Resolves once all that was found missing so far is there.
  settle() { return Promise.all(this.#asked.values()) }

  // Resolves once a line can be found.
  async chart(line) { while (!this.find(line)) await this.settle() }

  // The wing for a move from another wing, or null while it is missing.
  enter(wing, uci) {
    const wings = this.open(wing)
    const next = wings.find(w => w.uci === uci) ?? this.open(wings.at(-1))?.find(w => w.uci === uci)
    if (!next) return null
    next.key ??= applyUci(next.parent.key, uci).key
    return next
  }

  find(line) { return line.reduce((wing, uci) => wing && this.enter(wing, uci), this.root) }
}

// The moves that lead to a wing.
export function lineTo(wing) {
  const line = []
  for (let w = wing; w; w = w.parent) if (w.uci) line.unshift(w.uci)
  return line
}

// The wings around a wing, itself first and the whole atlas last.
export function around(wing) {
  const wings = []
  for (let w = wing; w; w = w.parent) wings.push(w)
  return wings
}

// Where a wing lies on the panel, in a view given by where another one does.
export function boxIn({ wing, box }, target) {
  const shared = new Set(around(target))
  while (!shared.has(wing)) {
    box = outside(box, wing.place)
    wing = wing.parent
  }
  const down = around(target)
  return down.slice(0, down.indexOf(wing)).reduceRight((outer, w) => inside(outer, w.place), box)
}

// The same view, given by the smallest wing that fills the panel, or else the whole atlas.
export function widen({ wing, box }, panel) {
  const fills = () => box.x <= 0 && box.y <= 0 && box.x + box.width >= panel.width && box.y + box.height >= panel.height
  while (wing.parent && !fills()) {
    box = outside(box, wing.place)
    wing = wing.parent
  }
  return { wing, box }
}
