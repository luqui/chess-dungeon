import { START, applyUci } from './book.js'
import { randomFrom } from './chance.js'

// How much smaller each gap on the trail is than the one below it.
const BUNCH = 0.78
// How soon the trainee's place comes near its lowest height, and that height, as a part of the area.
const SINK = 0.72
const LOWEST = 0.5
// How far the trail sways to the sides, as a part of the width, and at most of the height.
const SWAY = 0.15
const STEEPEST = 0.24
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

// The moves on from positions: those that the trainee knows, and those of the book.
export class Ways {
  #next = new Map()
  constructor(book) { this.book = book }

  after(key, uci) {
    const id = `${key} ${uci}`
    if (!this.#next.has(id)) this.#next.set(id, applyUci(key, uci))
    return this.#next.get(id)
  }

  // As [{ uci, weight, isKnown }], in an order that never changes. `among` replaces the moves of the book.
  from(key, known, among = null) {
    const theory = this.book.theory(key)
    const others = among ?? [...theory].sort((a, b) => b.games - a.games).slice(0, MOST).map(m => m.uci)
    const games = new Map(theory.map(m => [m.uci, m.games]))
    const total = theory.reduce((sum, m) => sum + Math.sqrt(m.games), 0) || 1
    const ucis = [...new Set([...known, ...others])]
    const place = new Map(ucis.map(uci => [uci, randomFrom(`${key} ${uci}`)()]))
    return ucis.sort((a, b) => place.get(a) - place.get(b) || (a < b ? -1 : 1))
      .map(uci => ({ uci, isKnown: known.includes(uci), weight: 0.5 / ucis.length + Math.sqrt(games.get(uci) ?? 0) / total }))
  }
}

// Lays out the game tree as roots that grow down from town, around the end of a line. The
// whole line shows, however long: older parts of it are bunched together at the top.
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

  const fan = (start, line, children, { axis, spread, rx, ry, depth, least, part }) => {
    const grow = (parent, toward, line, children, from, to, level, door) => {
      const total = children.reduce((sum, { weight }) => sum + weight, 0)
      let angle = from
      for (const { uci, weight, isKnown } of children) {
        const span = (to - from) * weight / total
        const middle = angle + span / 2
        const way = [...line, uci]
        const id = lineId(way)
        const { key } = ways.after(parent.key, uci)
        const far = level => (1 - (1 - STEP) ** level) / (1 - (1 - STEP) ** depth)
        const stray = 1 - 0.18 * randomFrom(id)() * (level > 1)
        const place = angled(start, middle, rx * far(level) * stray, ry * far(level) * stray)
        // It leaves the last root the way that one went, so that they join smoothly.
        const bend = Math.hypot(place.x - parent.x, place.y - parent.y) * 0.45
        const bends = [angled(parent, toward, bend, bend), angled(place, middle, -bend, -bend)]
        const node = { ...place, key, from: lineId(line), bends, kind: kindOf(key, isKnown), part, uci, door: door ?? uci, level }
        nodes.set(id, node)
        const width = span * Math.min(rx, ry) * far(level)
        if (level < depth && width > least[isKnown ? 'known' : 'dark']) {
          grow(node, middle, way, ways.from(key, isKnown ? movesFrom(key) : []), angle, angle + span, level + 1, node.door)
        }
        angle += span
      }
    }
    grow(start, axis, line, children, axis - spread, axis + spread, 1, null)
  }

  const count = line.length
  const depth = LOWEST * area.height * (1 - SINK ** count)
  const all = count ? (1 - BUNCH ** count) : 1
  const heightOf = i => top.y + depth * (BUNCH ** (count - i) - BUNCH ** count) / all
  const trail = [{ ...top, key: START }]
  line.forEach((uci, i) => {
    // Rooms lie on alternate sides, and the replies between them on the way.
    const swing = Math.sin((i + 1) * Math.PI / 2 + Math.PI / 4) * Math.min(SWAY * area.width, STEEPEST * area.height)
    const x = i + 1 === count ? top.x : top.x + swing * (0.35 + 0.65 * BUNCH ** (count - i - 2))
    trail.push({ x, y: heightOf(i + 1), key: ways.after(trail[i].key, uci).key })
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
    const side = Math.sign(node.x - trail[i + 1].x) || 1
    const others = ways.from(node.key, movesFrom(node.key)).filter(({ uci }) => uci !== line[i])
    fan(node, line.slice(0, i), others, { ...SIDE, axis: side * SIDE.axis, rx: Math.min(1.6 * reach, SIDE.widest * area.width), ry: reach, part: 'side' })
  })
  const here = trail.at(-1)
  fan(here, line, ways.from(here.key, movesFrom(here.key), doors), {
    ...FAN, axis: 0, rx: area.width / 2, ry: area.y + area.height - here.y, part: 'fan',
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
