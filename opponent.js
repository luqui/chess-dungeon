import { applyUci, positionAfter } from './book.js'

export function pickWeighted(items, weight, random) {
  let r = random() * items.reduce((sum, x) => sum + weight(x), 0)
  return items.find(x => (r -= weight(x)) < 0) ?? items.at(-1)
}

// A style maps a game's history to the moves it might play, as [{ uci, weight }].

// An opponent who plays in a style, but heads for the positions in `toward` when
// the style allows it, with a chance of `pull` at each move.
export const opponent = (style, toward = new Set(), pull = 1) => async (history, random) => {
  const moves = await style(history)
  const steered = moves.filter(m => m.weight > 0 && toward.has(applyUci(positionAfter(history), m.uci).key))
  return pickWeighted(steered.length && random() < pull ? steered : moves, m => m.weight, random).uci
}
