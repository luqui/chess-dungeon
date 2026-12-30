import { isLow } from './flame.js'

export const KEY = 'openings-hints'
// What a trainee may come upon that takes a word the first time.
export const HINTS = ['elos', 'threat', 'mistake', 'portal', 'lantern', 'death']
// Where someone may be stuck who missed the hint.
const URGENT = ['threat', 'mistake']

export const isUrgent = id => URGENT.includes(id)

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

// Which hints were met. Each is given at the first place where the trainee comes upon its matter, for as long as they
// are there, and never again, unless they are reminded.
export class Hints {
  #given = null

  constructor(storage) {
    this.storage = storage
    const met = new Set(JSON.parse(storage.getItem(KEY) ?? '[]'))
    this.met = HINTS.filter(id => met.has(id))
  }

  // Tells whether to give the hint about a matter, which may be null, at a place.
  comesUp(id, place) {
    if (id && !this.met.includes(id)) this.remind(id, place)
    return !!id && this.#given === `${id} ${place}`
  }

  // Gives a hint at a place, whether it was met or not.
  remind(id, place) {
    this.#given = `${id} ${place}`
    this.met = HINTS.filter(other => other === id || this.met.includes(other))
    this.storage.setItem(KEY, JSON.stringify(this.met))
  }

  forget() {
    this.met = []
    this.#given = null
    this.storage.removeItem(KEY)
  }
}
