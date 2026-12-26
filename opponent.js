import { START } from './book.js'

export function pickWeighted(items, weight, random) {
  let r = random() * items.reduce((sum, x) => sum + weight(x), 0)
  return items.find(x => (r -= weight(x)) < 0) ?? items.at(-1)
}

// An opponent who plays theory as often as people do, and then as `predict` says
// they would: it maps the moves so far to { uci: probability }.
export const humanOpponent = (book, predict) => async (history, random) => {
  const theory = book.theory(history.at(-1)?.key ?? START)
  if (theory.length) return pickWeighted(theory, m => m.games, random).uci
  return pickWeighted(Object.entries(await predict(history.map(h => h.uci))), ([, p]) => p, random)[0]
}
