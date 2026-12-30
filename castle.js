import { applyUci, historyOf, positionAfter, turnOf } from './book.js'
import { chanceOf } from './chance.js'
import { goodOptions } from './judgement.js'
import { GOOD } from './merit.js'

// The most replies that an opponent's hall has doors for, besides those that were seen.
const REPLIES = 4
// The most shut doors that a hall outside the book has, and those that it has in the book for moves that are not there.
// Where no move deserves anything, it has some for the best.
const MOST = { outside: 7, better: 3, unpaid: 3 }

// Where a door is among the others of its hall, below 1 for those that the hall was first seen with, and above for additions.
// It tells nothing about the move but when its door was added.
function orderOf(key, uci, { first, added }) {
  const chance = chanceOf(`${uci} ${key}`)
  if (!first.length || first.includes(uci)) return chance
  return 1 + (added.includes(uci) ? added.indexOf(uci) : added.length + chance)
}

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

  // The doors of the hall at the end of a line, from left to right, as { uci, san, key, isOpen, isRefuted, isHidden, isCleared, loot, depthOfGrave, isAddition }.
  // - `isHidden` marks a move that the trainee is to find.
  // - `loot` is the merit that the move would be paid for now, or 0. Replies are never paid for.
  // - `depthOfGrave` tells how many levels below this hall the nearest dropped loot lies that way, or is null.
  // - `isAddition` marks a door that the hall got after it was first seen. They come last, in turn.
  // The `taken` moves are open too, even if they were not recorded yet.
  doors(line, taken = []) {
    const history = historyOf(line)
    const key = positionAfter(history)
    const found = [...new Set([...this.found(key), ...taken])]
    const isMine = turnOf(key) === this.color
    const refuted = this.dungeon.refuted(key)
    const shut = isMine ? this.#toFind(key) : this.book.theory(key).length ? this.#likely(key) : this.guess(line)
    const seen = this.dungeon.doorsSeen(key)
    const offers = isMine ? this.dungeon.offers(history) : {}
    return [...new Set([...found, ...shut, ...refuted])].map(uci => {
      const { key: next, san } = applyUci(key, uci)
      const isOpen = found.includes(uci)
      const isRefuted = refuted.includes(uci)
      const order = orderOf(key, uci, seen)
      return { uci, san, key: next, isOpen, isRefuted, isHidden: isMine && !isOpen && !isRefuted, isCleared: isOpen && this.dungeon.isCleared(next), loot: offers[uci] ?? 0, depthOfGrave: this.waysToGraves.has(next) ? this.waysToGraves.get(next) + 1 : null, isAddition: order >= 1, order }
    }).sort((a, b) => a.order - b.order)
  }

  // The doors of a hall that is shown, which keep their order from then on.
  furnish(line, taken) {
    const doors = this.doors(line, taken)
    this.dungeon.seeDoors(positionAfter(historyOf(line)), doors.map(({ uci }) => uci))
    return doors
  }

  // The only move from the hall at the end of a line that leads to dropped loot, or null if there are none or several, or
  // if the trainee should not go there unasked.
  towardLoot(line) {
    const [door, ...others] = this.doors(line).filter(d => d.depthOfGrave)
    if (!door || others.length || !door.isOpen || door.isRefuted) return null
    return door.uci
  }

  #toFind(key) {
    const good = this.#good(key, this.dungeon.merits(key))
    return good.length ? good : this.dungeon.best(key).slice(0, MOST.unpaid)
  }

  #good(key, merits) {
    const best = Object.entries(merits ?? {}).sort((a, b) => b[1] - a[1]).map(([uci]) => uci)
    if (!this.book.theory(key).length) return best.slice(0, MOST.outside)
    const better = best.filter(uci => merits[uci] > GOOD).slice(0, MOST.better)
    return [...goodOptions(this.book, key, this.advantage).map(m => m.uci), ...better]
  }

  #likely(key) { return this.book.theory(key).sort((a, b) => b.games - a.games).slice(0, REPLIES).map(m => m.uci) }
}
