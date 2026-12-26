import { winPercent } from './book.js'

// The expected score (percent) that `advantage` centipawns is worth from level.
export const worth = advantage => winPercent(advantage) - 50

// Whether standing at `cp` has given away the significant amount since a high point
// of `high` percent. Whoever still has a significant advantage has given nothing away.
export const givesAway = (high, cp, advantage) =>
  cp < advantage && high - winPercent(cp) >= worth(advantage) - 1e-9

export const goodOptions = (book, key, advantage) => {
  const best = winPercent(book.best(key))
  return book.theory(key).filter(m => !givesAway(best, m.cp, advantage))
}
