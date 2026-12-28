import { applyUci, turnOf } from './book.js'
import { chanceOf } from './chance.js'
import { goodOptions } from './judgement.js'
import { GOOD } from './merit.js'

// The most replies that an opponent's hall has doors for, besides those that were seen.
const REPLIES = 4
// The most shut doors that a hall outside the book has, and those that it has in the book for moves that are not there.
const MOST = { outside: 7, better: 3 }

const nexts = new Map()
// Where a move leads, as { key, san }.
export function after(key, uci) {
  const id = `${key} ${uci}`
  if (!nexts.has(id)) nexts.set(id, applyUci(key, uci))
  return nexts.get(id)
}

// Where a door is among the others of its hall. It depends on nothing else, so it tells nothing about the move.
const orderOf = (key, uci) => chanceOf(`${uci} ${key}`)

// The dungeon of one colour as a building. Every position is a hall, and the moves from there are its doors. The
// doors of moves that were played stand open. Those of other good moves are shut, and so are those of likely replies.
//
// `guess(line)` gives the likely replies outside the book.
export class Castle {
  constructor({ book, dungeon, explorer, advantage, guess = () => [] }) {
    Object.assign(this, { book, dungeon, explorer, advantage, guess, color: dungeon.color })
    this.waysToGraves = dungeon.waysToGraves
  }

  found(key) { return Object.keys(this.explorer.edges(this.color)[key] ?? {}) }

  // The doors of a hall from left to right, as { uci, san, key, isOpen, isCleared, loot, hasGrave }.
  // - `loot` is the greatest merit to be earned by the move, or by the next one of the trainee as far as they know.
  // - `hasGrave` tells whether dropped loot lies that way.
  // `merits` are those of the moves from there, if they are known, and `line` leads there. The `taken` moves are open
  // too, even if they were not recorded yet.
  doors(key, { merits = null, line = [], taken = [] } = {}) {
    const found = [...new Set([...this.found(key), ...taken])]
    const isMine = turnOf(key) === this.color
    const shut = isMine ? this.#good(key, merits) : this.book.theory(key).length ? this.#likely(key) : this.guess(line)
    const isWorthwhile = isMine && !!this.dungeon.left(key)
    return [...new Set([...found, ...shut])].map(uci => {
      const { key: next, san } = after(key, uci)
      const isOpen = found.includes(uci)
      const own = isWorthwhile ? merits?.[uci] ?? 0 : 0
      return {
        uci, san, key: next, isOpen, isCleared: isOpen && this.dungeon.isCleared(next),
        loot: Math.max(own, isOpen ? this.#beyond(next) : 0), hasGrave: this.waysToGraves.has(next), order: orderOf(key, uci),
      }
    }).sort((a, b) => a.order - b.order)
  }

  // What is left to earn in the first rooms of the trainee from a position on.
  #beyond(key) {
    if (turnOf(key) === this.color) return this.dungeon.left(key)
    return Math.max(0, ...this.found(key).map(uci => this.dungeon.left(after(key, uci).key)))
  }

  #good(key, merits) {
    const best = Object.entries(merits ?? {}).sort((a, b) => b[1] - a[1]).map(([uci]) => uci)
    if (!this.book.theory(key).length) return best.slice(0, MOST.outside)
    const better = best.filter(uci => merits[uci] > GOOD).slice(0, MOST.better)
    return [...goodOptions(this.book, key, this.advantage).map(m => m.uci), ...better]
  }

  #likely(key) { return this.book.theory(key).sort((a, b) => b.games - a.games).slice(0, REPLIES).map(m => m.uci) }
}
