import { START, winPercent } from './book.js'

// The most expected score (percent) that a perfect opponent gives up for variety.
const VARIETY = 2

export function pickWeighted(items, weight, random) {
  let r = random() * items.reduce((sum, x) => sum + weight(x), 0)
  return items.find(x => (r -= weight(x)) < 0) ?? items.at(-1)
}

const positionAfter = history => history.at(-1)?.key ?? START

// An opponent who plays theory as often as people do, and then as `predict` says
// they would: it maps the moves so far to { uci: probability }.
export const humanOpponent = (book, predict) => async (history, random) => {
  const theory = book.theory(positionAfter(history))
  if (theory.length) return pickWeighted(theory, m => m.games, random).uci
  return pickWeighted(Object.entries(await predict(history.map(h => h.uci))), ([, p]) => p, random)[0]
}

// An opponent who plays the soundest theory, and then the engine's best moves.
export const perfectOpponent = (book, analyst) => async (history, random) => {
  const key = positionAfter(history)
  const sound = book.theory(key).filter(m => winPercent(book.best(key)) - winPercent(m.cp) <= VARIETY)
  return sound.length ? pickWeighted(sound, m => m.games, random).uci : (await analyst.lines(key))[0].uci
}
