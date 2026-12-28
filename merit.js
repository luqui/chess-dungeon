import { winPercent } from './book.js'
import { givesAway } from './judgement.js'

// How far apart moves may be, in points of expected score (percent), and still count as equally good.
const TIED = 1

// The number of these rules. It goes up when they change, or what predicts the players does, since
// grades and replies are saved.
export const RULES = 4

export const [GOOD, GREAT, BRILLIANT] = [1, 2, 3]
// The most players who would do as well by a move of each merit, as a share.
const FINDERS = { [GOOD]: 0.7, [GREAT]: 0.4, [BRILLIANT]: 0.1 }

// The names of the elos that a merit is worth at a position: the first, the second and so on, so
// that all the moves found there are worth as much as the best of them.
export const elosFor = (key, merit) => Array.from({ length: merit }, (_, i) => `${key} #${i + 1}`)
// The names of all that an elo comes to when it is paid several times over.
export const timesOver = (elo, times) => [elo, ...Array.from({ length: times - 1 }, (_, i) => `${elo} x${i + 2}`)]
// Whether it took a brilliant move to earn an elo.
export const isBrilliant = elo => elo.endsWith(` #${BRILLIANT}`)

// The moves that are tied for best, by their names.
export function bestOf(moves) {
  const best = Math.max(...moves.map(({ cp }) => winPercent(cp)))
  return moves.filter(({ cp }) => best - winPercent(cp) <= TIED).map(({ uci }) => uci)
}

// What a move deserves, or 0. `moves` are { uci, cp }, and those left out are taken to be wrong.
// `chances` tells how likely players are to play each move, as { uci: probability }. A move that
// gives away `advantage` is a mistake and deserves nothing. Any other deserves more the fewer players
// would do as well, but only one that is tied for best can be brilliant.
export function meritOf(uci, moves, chances, advantage) {
  const move = moves.find(m => m.uci === uci)
  const best = Math.max(...moves.map(({ cp }) => winPercent(cp)))
  if (!move || givesAway(best, move.cp, advantage)) return 0
  const asGood = moves.filter(({ cp }) => winPercent(move.cp) - winPercent(cp) <= TIED)
  const finders = asGood.reduce((sum, m) => sum + (chances[m.uci] ?? 0), 0)
  if (finders <= FINDERS[BRILLIANT] && bestOf(moves).includes(uci)) return BRILLIANT
  return [GREAT, GOOD].find(merit => finders <= FINDERS[merit]) ?? 0
}
