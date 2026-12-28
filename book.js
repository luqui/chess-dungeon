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

export function applyUci(key, uci) {
  const chess = boardAt(key)
  const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
  return { key: keyOf(chess), san: move.san }
}

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }

// How many pawns' worth of pieces a side has more than the other.
export const materialLead = (key, side) => boardAt(key).board().flat().filter(Boolean)
  .reduce((sum, { type, color }) => sum + (color === side ? 1 : -1) * PIECE_VALUES[type], 0)

// A Book means a finite graph of positions ("theory"), closed under `theory` moves,
// in which moves are graded by their eval for the player making them.
export class Book {
  constructor(data) {
    this.source = data.source
    this.positions = data.positions
  }

  has(key) { return Object.hasOwn(this.positions, key) }
  name(key) { return this.positions[key]?.name }

  // Every graded move. It includes the best one, but not every legal one.
  moves(key) {
    return Object.entries(this.positions[key]?.moves ?? {})
      .map(([uci, [cp, games]]) => ({ uci, cp, games }))
  }

  // The moves that stay inside the book.
  theory(key) { return this.moves(key).filter(m => m.games > 0) }

  best(key) { return Math.max(...this.moves(key).map(m => m.cp)) }
}
