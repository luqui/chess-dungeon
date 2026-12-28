import { winPercent } from './book.js'

// How far from the best move others may be, in points of expected score (percent).
const TIED = 1
const CLOSE = 2
const WRONG = 3
// The most moves that can be tied for best and still deserve more than a good one.
const FEW = 2
// Shares of the players who would play one of the best moves, or a wrong one.
const OBVIOUS = 0.7
const RARE = 0.1
const TEMPTING = 0.5

// The number of these rules. It goes up when they change, or what predicts the players does, since
// grades and replies are saved.
export const RULES = 3

export const [GOOD, BEST, BRILLIANT] = [1, 2, 3]

// The names of the elos that a merit is worth at a position: the first, the second and so on, so
// that all the moves found there are worth as much as the best of them.
export const elosFor = (key, merit) => Array.from({ length: merit }, (_, i) => `${key} #${i + 1}`)
// Whether it took a brilliant move to earn an elo.
export const isBrilliant = elo => elo.endsWith(` #${BRILLIANT}`)

// What a move deserves, or 0. `moves` are { uci, cp }, and those left out are taken to be wrong.
// `chances` tells how likely players are to play each move, as { uci: probability }.
// - A good move is close to the best one, or is one of the best where there are many, or where most
//   players would find one.
// - The best move is tied with one other at most.
// - A brilliant move is one of the best where few find one, and most go wrong.
export function meritOf(uci, moves, chances) {
  const best = Math.max(...moves.map(({ cp }) => winPercent(cp)))
  const within = loss => {
    const near = new Set(moves.filter(({ cp }) => best - winPercent(cp) <= loss).map(move => move.uci))
    return { has: near.has(uci), count: near.size, share: Object.entries(chances).reduce((sum, [move, p]) => sum + (near.has(move) ? p : 0), 0) }
  }
  const tied = within(TIED)
  if (!tied.has) return within(CLOSE).has ? GOOD : 0
  if (tied.share >= OBVIOUS) return GOOD
  if (tied.share < RARE && 1 - within(WRONG).share >= TEMPTING) return BRILLIANT
  return tied.count <= FEW ? BEST : GOOD
}
