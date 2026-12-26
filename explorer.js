import { START, applyUci, turnOf } from './book.js'

const STORAGE_KEY = 'openings-tree'
const LEGACY_KEY = 'openings-progress'
const RECORDED_PLIES = 30

// What the trainee has explored, for each colour: `edges` counts the moves played
// by either side at each position, `levels` holds the lowest level of opponent to
// play each reply, and `ends` holds how lines finished.
export class Explorer {
  constructor(storage, book) {
    this.storage = storage
    const saved = storage.getItem(STORAGE_KEY)
    this.trees = saved ? JSON.parse(saved) : fromLegacy(JSON.parse(storage.getItem(LEGACY_KEY) ?? '{}'), book)
  }

  // Erases what is stored. A new Explorer then starts empty.
  forget() { for (const key of [STORAGE_KEY, LEGACY_KEY]) this.storage.removeItem(key) }

  edges(color) { return this.trees[color].edges }
  ends(color) { return this.trees[color].ends }
  levels(color) { return (this.trees[color].levels ??= {}) }
  count(color, key, uci) { return this.edges(color)[key]?.[uci] ?? 0 }
  wins(color) { return Object.values(this.ends(color)).filter(r => r === 'won').length }

  // Every position from which recorded moves lead to a loss, that loss included.
  towardLosses(color) {
    const parents = new Map()
    for (const [from, moves] of Object.entries(this.edges(color))) {
      for (const uci of Object.keys(moves)) {
        const { key } = applyUci(from, uci)
        parents.set(key, [...parents.get(key) ?? [], from])
      }
    }
    const found = new Set()
    const queue = Object.entries(this.ends(color)).filter(([, result]) => result === 'lost').map(([key]) => key)
    for (let key; (key = queue.pop());) {
      if (found.has(key)) continue
      found.add(key)
      queue.push(...parents.get(key) ?? [])
    }
    return found
  }

  // Records a game's history of { from, uci, key } from ply `start` onwards, against
  // an opponent of some level, and its result once it has one. Winning a game settles any loss along its way.
  record(color, history, { start = 0, result = null, level = null } = {}) {
    const line = history.slice(0, RECORDED_PLIES)
    for (const { from, uci } of line.slice(start)) {
      const moves = (this.edges(color)[from] ??= {})
      moves[uci] = (moves[uci] ?? 0) + 1
      if (level && turnOf(from) !== color) {
        const levels = (this.levels(color)[from] ??= {})
        levels[uci] = Math.min(levels[uci] ?? level, level)
      }
    }
    if (result === 'won') {
      for (const { from } of history) if (this.ends(color)[from] === 'lost') delete this.ends(color)[from]
    }
    if (result && line.length) this.ends(color)[line.at(-1).key] = result
    this.storage.setItem(STORAGE_KEY, JSON.stringify(this.trees))
  }
}

// Progress used to count only the trainee's own moves. The opponent's moves
// between them are those that join two recorded positions.
function fromLegacy(counts, book) {
  const trees = { w: { edges: {}, ends: {} }, b: { edges: {}, ends: {} } }
  const visits = key => Object.values(counts[key] ?? {}).reduce((a, b) => a + b, 0)
  const join = (edges, key) => {
    for (const { uci } of book.theory(key)) {
      const n = visits(applyUci(key, uci).key)
      if (n) (edges[key] ??= {})[uci] = n
    }
  }
  for (const [key, moves] of Object.entries(counts)) {
    const { edges } = trees[turnOf(key)]
    edges[key] = { ...moves }
    for (const uci of Object.keys(moves)) join(edges, applyUci(key, uci).key)
  }
  join(trees.b.edges, START)
  return trees
}
