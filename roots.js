import { START, applyUci } from './book.js'
import { randomFrom } from './chance.js'

// How much smaller each gap on the trail is than the one below it.
const BUNCH = 0.78
// How soon the trainee's place comes near its lowest height, and that height, as a part of the area.
const SINK = 0.72
const LOWEST = 0.5
// How far the trail leans to a side for each step down, and how far it may get in all, as a part of the width.
const LEAN = 0.45
const ASTRAY = 0.2
// How much of the way left each step into a fan covers.
const STEP = 0.32
const FAN = { depth: 8, spread: 1.36, least: { known: 1.2, dark: 5 } }
const SIDE = { depth: 5, axis: 1.05, spread: 0.5, reach: 1.5, widest: 0.3, smallest: 12, least: { known: 1.5, dark: 7 } }
// The most moves of the book that a dark root splits into.
const MOST = 4
// How far apart the places on a root are that pointing is compared with, in pixels.
const SAMPLE = 5

const lineId = line => line.join(' ')
const angled = ({ x, y }, angle, rx, ry) => ({ x: x + Math.sin(angle) * rx, y: y + Math.cos(angle) * ry })

// Shares out the angles between two among moves, by weight.
function shareOut(moves, from, to) {
  const total = moves.reduce((sum, { weight }) => sum + weight, 0)
  let angle = from
  return moves.map(move => ({ ...move, from: angle, to: angle += (to - from) * move.weight / total }))
}

// The same, but each move stays on its own side of the middle.
function shareSides(moves, from, to) {
  const middle = (from + to) / 2
  return [...shareOut(moves.filter(({ turn }) => turn < 0), from, middle), ...shareOut(moves.filter(({ turn }) => turn > 0), middle, to)]
}

// The moves on from positions: those that the trainee knows, and those of the book.
export class Ways {
  #next = new Map()
  #turns = new Map()
  constructor(book) { this.book = book }

  after(key, uci) {
    const id = `${key} ${uci}`
    if (!this.#next.has(id)) this.#next.set(id, applyUci(key, uci))
    return this.#next.get(id)
  }

  // Which way a move turns off the way to a position, from -1 for left to 1 for right. It
  // depends on nothing else. The most played moves are spread evenly over both sides.
  turn(key, uci) {
    const id = `${key} ${uci}`
    if (!this.#turns.has(id)) {
      const rank = this.#ranked(key).findIndex(m => m.uci === uci)
      const random = randomFrom(id)
      const size = 0.4 + 0.6 * random()
      const isLeft = rank < 0 ? random() < 0.5 : (rank % 4 === 0 || rank % 4 === 3) === randomFrom(key)() < 0.5
      this.#turns.set(id, isLeft ? -size : size)
    }
    return this.#turns.get(id)
  }

  #ranked(key) { return [...this.book.theory(key)].sort((a, b) => b.games - a.games) }

  // As [{ uci, weight, turn, isKnown }], from left to right. `among` replaces the moves of the book.
  from(key, known, among = null) {
    const theory = this.#ranked(key)
    const others = among ?? theory.slice(0, MOST).map(m => m.uci)
    const games = new Map(theory.map(m => [m.uci, m.games]))
    const total = theory.reduce((sum, m) => sum + Math.sqrt(m.games), 0) || 1
    const ucis = [...new Set([...known, ...others])]
    return ucis.map(uci => ({
      uci, turn: this.turn(key, uci), isKnown: known.includes(uci), weight: 0.5 / ucis.length + Math.sqrt(games.get(uci) ?? 0) / total,
    })).sort((a, b) => a.turn - b.turn || (a.uci < b.uci ? -1 : 1))
  }
}

// Lays out the game tree as roots that grow down from town, around the end of a line. The
// whole line shows, however long: older parts of it are bunched together at the top. A move is
// on the same side of its parent, and of its siblings, in every layout.
//
// - `area` is where to lay it out, as { x, y, width, height }.
// - `movesFrom(key)` lists the moves that the trainee knows, and `isCleared(key)` tells whether a room is cleared.
// - `doors` are the moves to show at the end of the line, besides those that are known.
//
// Gives a Map from lines (their moves, with spaces between) to { x, y, from, bends, kind, part, door, uci },
// parents first. `from` is the line before, and `bends` are the control points of the curve from there.
// - `part` is 'trail', 'side' for what branches off it, or 'fan' for what lies ahead, beyond the move `door`.
// - `kind` is 'cleared', 'seen' or 'dark'.
export function layoutRoots(ways, { line, area, movesFrom, isCleared, doors = null }) {
  const nodes = new Map()
  const top = { x: area.x + area.width / 2, y: area.y }
  const kindOf = (key, isKnown) => (!isKnown ? 'dark' : isCleared(key) ? 'cleared' : 'seen')

  // `rx` is the reach to the left and to the right.
  const fan = (start, line, shares, { axis, rx: [left, right], ry, depth, least, part }) => {
    const grow = (parent, toward, line, shares, level, door) => {
      const far = level => (1 - (1 - STEP) ** level) / (1 - (1 - STEP) ** depth)
      // Siblings end at one distance, which is always beyond their parent.
      const reach = far(level - 0.5 * randomFrom(lineId(line))() * (level > 1))
      for (const { uci, isKnown, from, to } of shares) {
        const middle = (from + to) / 2
        const way = [...line, uci]
        const { key } = ways.after(parent.key, uci)
        const rx = middle < 0 ? left : right
        const place = angled(start, middle, rx * reach, ry * reach)
        // It leaves the last root the way that one went, so that they join smoothly.
        const bend = Math.hypot(place.x - parent.x, place.y - parent.y) * 0.45
        const bends = [angled(parent, toward, bend, bend), angled(place, middle, -bend, -bend)]
        const node = { ...place, key, from: lineId(line), bends, kind: kindOf(key, isKnown), part, uci, door: door ?? uci, level }
        nodes.set(lineId(way), node)
        const width = (to - from) * Math.min(rx, ry) * far(level)
        if (level < depth && width > least[isKnown ? 'known' : 'dark']) {
          grow(node, middle, way, shareSides(ways.from(key, isKnown ? movesFrom(key) : []), from, to), level + 1, node.door)
        }
      }
    }
    grow(start, axis, line, shares, 1, null)
  }

  const count = line.length
  const depth = LOWEST * area.height * (1 - SINK ** count)
  const all = count ? (1 - BUNCH ** count) : 1
  const heightOf = i => top.y + depth * (BUNCH ** (count - i) - BUNCH ** count) / all
  const trail = [{ ...top, key: START }]
  const lean = Math.min(LEAN, ASTRAY * area.width / (LOWEST * area.height))
  line.forEach((uci, i) => {
    const { x, y, key } = trail[i]
    const next = heightOf(i + 1)
    trail.push({ x: x + ways.turn(key, uci) * lean * (next - y), y: next, key: ways.after(key, uci).key })
  })
  trail.forEach((node, i) => {
    const before = trail[i - 1]
    const slope = k => {
      const [a, b] = [trail[Math.max(0, k - 1)], trail[Math.min(count, k + 1)]]
      return k === 0 || k === count ? { x: 0, y: (b.y - a.y) / 2 } : { x: (b.x - a.x) / 2, y: (b.y - a.y) / 2 }
    }
    const [out, into] = [before && slope(i - 1), slope(i)]
    nodes.set(lineId(line.slice(0, i)), {
      ...node, from: i ? lineId(line.slice(0, i - 1)) : null, part: 'trail', kind: kindOf(node.key, true), uci: line[i - 1] ?? null, door: null, level: 0,
      bends: before ? [{ x: before.x + out.x / 3, y: before.y + out.y / 3 }, { x: node.x - into.x / 3, y: node.y - into.y / 3 }] : [node, node],
    })
  })
  trail.slice(0, -1).forEach((node, i) => {
    const reach = SIDE.reach * (trail[i + 1].y - node.y)
    if (reach < SIDE.smallest) return
    const all = ways.from(node.key, [...new Set([...movesFrom(node.key), line[i]])])
    const taken = all.findIndex(({ uci }) => uci === line[i])
    const rx = Math.min(1.6 * reach, SIDE.widest * area.width)
    for (const [side, others] of [[-1, all.slice(0, taken)], [1, all.slice(taken + 1)]]) {
      const axis = side * SIDE.axis
      fan(node, line.slice(0, i), shareOut(others, axis - SIDE.spread, axis + SIDE.spread), { ...SIDE, axis, rx: [rx, rx], ry: reach, part: 'side' })
    }
  })
  const here = trail.at(-1)
  fan(here, line, shareSides(ways.from(here.key, movesFrom(here.key), doors), -FAN.spread, FAN.spread), {
    ...FAN, axis: 0, rx: [here.x - area.x, area.x + area.width - here.x], ry: area.y + area.height - here.y, part: 'fan',
  })
  return nodes
}

// A place on a root, a part `t` of the way along it.
export function alongRoot(nodes, node, t) {
  const start = nodes.get(node.from)
  const [a, b] = node.bends
  const at = side => (1 - t) ** 3 * start[side] + 3 * (1 - t) ** 2 * t * a[side] + 3 * (1 - t) * t ** 2 * b[side] + t ** 3 * node[side]
  return { x: at('x'), y: at('y') }
}

// What pointing at a place means, as in step.js: a known move ahead, one to be found, or the way back.
export function stepAt(nodes, line, point, reach) {
  const here = nodes.get(lineId(line))
  let best = { gap: reach }
  const consider = (node, { x, y }) => {
    const gap = Math.hypot(x - point.x, y - point.y)
    if (gap < best.gap) best = { gap, node }
  }
  for (const node of nodes.values()) {
    if (node.from === null) {
      if (node !== here) consider(node, node)
      continue
    }
    const length = Math.hypot(node.x - nodes.get(node.from).x, node.y - nodes.get(node.from).y)
    const parts = Math.max(1, Math.ceil(length / SAMPLE))
    for (let i = 1; i <= parts; i++) consider(node, alongRoot(nodes, node, i / parts))
  }
  if (!best.node) return null
  const { part, door } = best.node
  if (part !== 'fan') return { back: true }
  return nodes.get(lineId([...line, door])).kind === 'dark' ? { fog: true } : { uci: door }
}
