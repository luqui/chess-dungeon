import { MATE_CP } from './engine.js'

export const plural = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`
export const percent = fraction => `${Math.floor(100 * fraction + 1e-6)}%`
// The last move of a line, with its number.
export const moveText = history => {
  const i = history.length - 1
  return i < 0 ? '' : `${Math.floor(i / 2) + 1}${i % 2 ? '\u2026' : '. '}${history[i].san}`
}
export const colorName = color => (color === 'w' ? 'White' : 'Black')

const signed = cp =>
  Math.abs(cp) >= MATE_CP ? (cp > 0 ? 'Mate' : '\u2212Mate')
  : `${Math.round(cp / 10) < 0 ? '\u2212' : '+'}${(Math.abs(cp) / 100).toFixed(1)}`

// An eval for `color`, told from White's side as is the convention.
export const evalFor = (color, cp) => signed(color === 'w' ? cp : -cp)
// Where the eval must stay for `color` to have at least `cp`.
export const limitFor = (color, cp) => `${color === 'w' ? 'above' : 'below'} ${evalFor(color, cp)}`
