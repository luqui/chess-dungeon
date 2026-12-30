import { Chess } from './vendor/chess.js/chess.js'

// A position's identity: placement, side to move, castling rights, en passant.
export const keyOf = chess => chess.fen().split(' ').slice(0, 4).join(' ')
export const boardAt = key => new Chess(`${key} 0 1`)
export const turnOf = key => key.split(' ')[1]
export const other = color => (color === 'w' ? 'b' : 'w')

export const START = keyOf(new Chess())

// Centipawns -> expected score in percent, for the side the eval favours when positive.
export const winPercent = cp => 100 / (1 + Math.exp(-0.00368208 * cp))
export const centipawns = percent => Math.log(percent / (100 - percent)) / 0.00368208

const nexts = new Map()
// Where a move leads, as { key, san }.
export function applyUci(key, uci) {
  const id = `${key} ${uci}`
  if (!nexts.has(id)) {
    const chess = boardAt(key)
    const { san } = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
    nexts.set(id, Object.freeze({ key: keyOf(chess), san }))
  }
  return nexts.get(id)
}

// The history of a line of moves from the start, as [{ from, uci, san, key }].
export function historyOf(line) {
  let from = START
  return line.map(uci => {
    const move = { from, uci, ...applyUci(from, uci) }
    from = move.key
    return move
  })
}

// The position that a history leads to.
export const positionAfter = history => history.at(-1)?.key ?? START

export const isMate = key => boardAt(key).isCheckmate()

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }

// How many pawns' worth of pieces a side has more than the other.
export const materialLead = (key, side) => boardAt(key).board().flat().filter(Boolean)
  .reduce((sum, { type, color }) => sum + (color === side ? 1 : -1) * PIECE_VALUES[type], 0)

// A Book means a finite graph of positions ("theory"), closed under `theory` moves,
// in which moves are graded by their eval for the player making them.
export class Book {
  constructor(data) {
    this.positions = data.positions
  }

  has(key) { return Object.hasOwn(this.positions, key) }
  name(key) { return this.positions[key]?.name }
  // The name of the opening that a line of positions after the start went into last, or null.
  nameOf(keys) { return keys.map(key => this.name(key)).filter(Boolean).at(-1) ?? null }

  // Every graded move. It includes the best one, but not every legal one.
  moves(key) {
    return Object.entries(this.positions[key]?.moves ?? {})
      .map(([uci, [cp, games]]) => ({ uci, cp, games }))
  }

  // The moves that stay inside the book.
  theory(key) { return this.moves(key).filter(m => m.games > 0) }

  best(key) { return Math.max(...this.moves(key).map(m => m.cp)) }
}
