import { winPercent } from './book.js'

// The advantage that a mistake gives away, and that opens a portal, in centipawns.
export const ADVANTAGE = 150

// How far apart moves may be, in points of expected score (percent), and still count as equally good.
const TIED = 1

export const isAsGood = (cp, best) => winPercent(best) - winPercent(cp) <= TIED

// The expected score (percent) that `advantage` centipawns is worth from level.
export const worth = advantage => winPercent(advantage) - 50

// Whether standing at `cp` has given away the significant amount since a high point
// of `high` percent. Whoever still has a significant advantage has given nothing away.
export const givesAway = (high, cp, advantage) =>
  cp < advantage && high - winPercent(cp) >= worth(advantage) - 1e-9

// Whether a move to `cp` leaves someone worse off by the significant amount, where the best move leads to `best`.
// To miss a chance does not: an advantage counts as level.
export const endangers = (best, cp, advantage) => givesAway(winPercent(Math.min(best, 0)), cp, advantage)

export const goodOptions = (book, key, advantage) => {
  const best = winPercent(book.best(key))
  return book.theory(key).filter(m => !givesAway(best, m.cp, advantage))
}
