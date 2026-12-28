import { START, applyUci, boardAt, turnOf } from './book.js'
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

const historyOf = line => {
  let key = START
  return line.map(uci => ({ from: key, uci, key: (key = after(key, uci).key) }))
}

// Where a door is among the others of its hall. It depends on nothing else, so it tells nothing about the move.
const orderOf = (key, uci) => chanceOf(`${uci} ${key}`)

// The dungeon of one colour as a building. Every position is a hall, and the moves from there are its doors. The
// doors of moves that were played stand open. Those of other good moves are shut, and so are those of likely replies. Those of
// refuted moves are boarded up.
//
// `guess(line)` gives the likely replies outside the book.
export class Castle {
  constructor({ book, dungeon, explorer, advantage, guess = () => [] }) {
    Object.assign(this, { book, dungeon, explorer, advantage, guess, color: dungeon.color })
    this.waysToGraves = dungeon.waysToGraves
  }

  found(key) { return Object.keys(this.explorer.edges(this.color)[key] ?? {}) }

  // The doors of the hall at the end of a line, from left to right, as { uci, san, key, isOpen, isRefuted, isHidden, isCleared, loot, depthOfGrave }.
  // - `isHidden` marks a move that the trainee is to find.
  // - `loot` is the merit that the move would be paid for now, or 0. Replies are never paid for.
  // - `depthOfGrave` tells how many levels below this hall the nearest dropped loot lies that way, or is null.
  // The `taken` moves are open too, even if they were not recorded yet.
  doors(line, taken = []) {
    const history = historyOf(line)
    const key = history.at(-1)?.key ?? START
    const found = [...new Set([...this.found(key), ...taken])]
    const isMine = turnOf(key) === this.color
    const refuted = this.dungeon.refuted(key)
    const shut = isMine ? this.#good(key, this.dungeon.merits(key)) : this.book.theory(key).length ? this.#likely(key) : this.guess(line)
    const offers = isMine ? this.dungeon.offers(history) : {}
    return [...new Set([...found, ...shut, ...refuted])].map(uci => {
      const { key: next, san } = after(key, uci)
      const isOpen = found.includes(uci)
      const isRefuted = refuted.includes(uci)
      return { uci, san, key: next, isOpen, isRefuted, isHidden: isMine && !isOpen && !isRefuted, isCleared: isOpen && this.dungeon.isCleared(next), loot: offers[uci] ?? 0, depthOfGrave: this.waysToGraves.has(next) ? this.waysToGraves.get(next) + 1 : null, order: orderOf(key, uci) }
    }).sort((a, b) => a.order - b.order)
  }

  // The only move from the hall at the end of a line that leads to dropped loot, or null if there are none or several, or
  // if the trainee should not go there unasked.
  towardLoot(line) {
    const [door, ...others] = this.doors(line).filter(d => d.depthOfGrave)
    if (!door || others.length || !door.isOpen || door.isRefuted || boardAt(door.key).isCheckmate()) return null
    return door.uci
  }

  #good(key, merits) {
    const best = Object.entries(merits ?? {}).sort((a, b) => b[1] - a[1]).map(([uci]) => uci)
    if (!this.book.theory(key).length) return best.slice(0, MOST.outside)
    const better = best.filter(uci => merits[uci] > GOOD).slice(0, MOST.better)
    return [...goodOptions(this.book, key, this.advantage).map(m => m.uci), ...better]
  }

  #likely(key) { return this.book.theory(key).sort((a, b) => b.games - a.games).slice(0, REPLIES).map(m => m.uci) }
}
