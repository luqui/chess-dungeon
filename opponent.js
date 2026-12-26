import { START, applyUci, winPercent } from './book.js'

// The most expected score (percent) that a perfect opponent gives up for variety.
const VARIETY = 2

export function pickWeighted(items, weight, random) {
  let r = random() * items.reduce((sum, x) => sum + weight(x), 0)
  return items.find(x => (r -= weight(x)) < 0) ?? items.at(-1)
}

const positionAfter = history => history.at(-1)?.key ?? START
const byPopularity = moves => moves.map(({ uci, games }) => ({ uci, weight: games }))

// Styles map a game's history to the moves they might play, as [{ uci, weight }].

// Plays theory as often as people do, and then as `predict` says they would: it
// maps the moves so far to { uci: probability }.
export const humanStyle = (book, predict) => async history => {
  const theory = book.theory(positionAfter(history))
  if (theory.length) return byPopularity(theory)
  return Object.entries(await predict(history.map(h => h.uci))).map(([uci, weight]) => ({ uci, weight }))
}

// Plays the soundest theory, and then the engine's best moves.
export const perfectStyle = (book, analyst) => async history => {
  const key = positionAfter(history)
  const sound = book.theory(key).filter(m => winPercent(book.best(key)) - winPercent(m.cp) <= VARIETY)
  return sound.length ? byPopularity(sound) : [{ uci: (await analyst.lines(key))[0].uci, weight: 1 }]
}

// An opponent who plays in a style, but heads for the positions in `toward` when
// the style allows it, with a chance of `pull` at each move.
export const opponent = (style, toward = new Set(), pull = 1) => async (history, random) => {
  const moves = await style(history)
  const steered = moves.filter(m => m.weight > 0 && toward.has(applyUci(positionAfter(history), m.uci).key))
  return pickWeighted(steered.length && random() < pull ? steered : moves, m => m.weight, random).uci
}
