import { readFileSync } from 'node:fs'
import { Book, START, applyUci, boardAt } from '../book.js'
import { Castle } from '../castle.js'
import { Dungeon } from '../dungeon.js'
import { Explorer } from '../explorer.js'
import { Quest } from '../quest.js'
import { memoryStorage, seeded } from './fixture.js'

export const book = new Book(JSON.parse(readFileSync(new URL('../book.json', import.meta.url))))

// Someone who has played games from the book at random, and `beyond` it if they are longer, as { castle, line, lines }. `line` is the last game.
export function walker(seed, games, { color = 'w', longest = 12, wander = 0, beyond = false } = {}) {
  const random = seeded(seed * 7919)
  const storage = memoryStorage()
  const [explorer, dungeon] = [new Explorer(storage, book), new Dungeon(new Quest(storage), color, async () => ({}))]
  const lines = Array.from({ length: games }, () => {
    const history = []
    let key = START
    const length = 3 + (longest - 2) * random()
    while (history.length < length) {
      const moves = random() < wander ? book.moves(key) : book.theory(key)
      if (!moves.length && beyond) moves.push(...boardAt(key).moves({ verbose: true }).map(m => ({ uci: m.lan })))
      if (!moves.length) break
      const { uci } = moves[Math.floor(random() ** 2 * moves.length)]
      history.push({ from: key, uci, ...applyUci(key, uci) })
      key = history.at(-1).key
    }
    explorer.record(color, history)
    dungeon.clear(history)
    return history.map(h => h.uci)
  })
  return { storage, castle: new Castle({ book, dungeon, explorer, advantage: 150 }), dungeon, explorer, line: lines.at(-1), lines }
}
