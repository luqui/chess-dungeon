import { MATE_CP } from './engine.js'

export const plural = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`
export const percent = fraction => `${Math.floor(100 * fraction + 1e-6)}%`
export const colorName = color => (color === 'w' ? 'White' : 'Black')
export const pawns = cp =>
  Math.abs(cp) >= MATE_CP ? (cp > 0 ? 'Mate' : '\u2212Mate')
  : `${Math.round(cp / 10) < 0 ? '\u2212' : '+'}${(Math.abs(cp) / 100).toFixed(1)}`
