import { winPercent } from './book.js'

// How far from the best move others may be, in points of expected score (percent).
const TIED = 1
const CLOSE = 2
const WRONG = 3
// Shares of the players who would play one of the best moves, or a wrong one.
const OBVIOUS = 0.7
const RARE = 0.1
const TEMPTING = 0.5

export const [GOOD, BEST, BRILLIANT] = [1, 2, 3]

// The names of the elos that a merit is worth at a position: the first, the second and so on, so
// that all the moves found there are worth as much as the best of them.
export const elosFor = (key, merit) => Array.from({ length: merit }, (_, i) => `${key} #${i + 1}`)
// Whether it took a brilliant move to earn an elo.
export const isBrilliant = elo => elo.endsWith(` #${BRILLIANT}`)

// What a move deserves, or 0. `moves` are { uci, cp }, and those left out are taken to be wrong.
// `chances` tells how likely players are to play each move, as { uci: probability }.
// - A good move is close to the best one, or is one of the best that most players would find.
// - The best move is tied for best.
// - A brilliant move is one of the best where few find one, and most go wrong.
export function meritOf(uci, moves, chances) {
  const best = Math.max(...moves.map(({ cp }) => winPercent(cp)))
  const within = loss => {
    const near = new Set(moves.filter(({ cp }) => best - winPercent(cp) <= loss).map(move => move.uci))
    return { has: near.has(uci), share: Object.entries(chances).reduce((sum, [move, p]) => sum + (near.has(move) ? p : 0), 0) }
  }
  const tied = within(TIED)
  if (!tied.has) return within(CLOSE).has ? GOOD : 0
  if (tied.share >= OBVIOUS) return GOOD
  return tied.share < RARE && 1 - within(WRONG).share >= TEMPTING ? BRILLIANT : BEST
}
