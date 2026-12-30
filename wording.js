import { MATE_CP } from './engine.js'

// A text that the picture shows already, so that it is only for those who cannot see that. Any other text is a string.
export const pictured = text => ({ pictured: text })
export const textOf = text => text?.pictured ?? text ?? ''
export const isPictured = text => text?.pictured !== undefined

export const plural = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`
// A move with its number, after so many `plies`.
export const numbered = (plies, san) => `${Math.floor(plies / 2) + 1}${plies % 2 ? '\u2026' : '. '}${san}`
// The last move of a line, with its number.
export const moveText = history => (history.length ? numbered(history.length - 1, history.at(-1).san) : '')
export const colorName = color => (color === 'w' ? 'White' : 'Black')

const signed = cp =>
  Math.abs(cp) >= MATE_CP ? (cp > 0 ? 'Mate' : '\u2212Mate')
  : `${Math.round(cp / 10) < 0 ? '\u2212' : '+'}${(Math.abs(cp) / 100).toFixed(1)}`

// An eval for `color`, told from White's side as is the convention.
export const evalFor = (color, cp) => signed(color === 'w' ? cp : -cp)
// Where the eval must stay for `color` to have at least `cp`.
export const limitFor = (color, cp) => `${color === 'w' ? 'above' : 'below'} ${evalFor(color, cp)}`
