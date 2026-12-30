import { isLow } from './flame.js'

export const KEY = 'openings-hints'
// What a trainee may come upon that takes a word the first time.
export const HINTS = ['elos', 'threat', 'mistake', 'portal', 'lantern', 'death']

// What the trainee comes upon in a game, or null. In a dungeon, `carried` is how many elos they have with them.
export function encounterIn(game, { isDungeon, carried = 0 }) {
  const { recovery, footing, free, stands, outcome } = game
  if (outcome) return null
  if (recovery) return recovery.done || recovery.isSunk ? null : 'mistake'
  if (!isDungeon) return null
  if (!free) return game.isInDanger && footing ? 'threat' : null
  return footing?.portal ? 'portal' : isLow(stands) ? 'lantern' : carried ? 'elos' : null
}

// What the trainee came upon after a trip that ended, or null.
export const encounterAfter = ({ result, lost, isGone }) => (result === 'died' && lost && !isGone ? 'death' : null)

// Which hints were met.
export class Hints {
  constructor(storage) {
    this.storage = storage
    const met = new Set(JSON.parse(storage.getItem(KEY) ?? '[]'))
    this.met = HINTS.filter(id => met.has(id))
  }

  // Tells whether a matter, which may be null, comes up for the first time.
  meet(id) {
    if (!id || this.met.includes(id)) return false
    this.met = HINTS.filter(other => other === id || this.met.includes(other))
    this.storage.setItem(KEY, JSON.stringify(this.met))
    return true
  }

  forget() {
    this.met = []
    this.storage.removeItem(KEY)
  }
}
