import { isLow } from './flame.js'

export const KEY = 'openings-hints'
// What a trainee may come upon that takes a word the first time.
export const HINTS = ['elos', 'ambush', 'threat', 'heart', 'battle', 'multiplier', 'stumble', 'portal', 'lantern', 'death', 'grave']

// What the trainee comes upon where a game waits for them, the most urgent first. `carried` is how many elos they have
// with them, `hasStumbled` whether a mistake lowered their multiplier, `isAmbushed` whether an ambush just brought them here, and `marksLoot` tells whether they see a way to those that they dropped.
export function encountersIn(game, { carried = 0, multiplier = 1, hasStumbled = false, isAmbushed = false, marksLoot = false }) {
  const { recovery, footing, free, stands, outcome } = game
  const those = matters => Object.keys(matters).filter(id => matters[id])
  const lantern = isLow(stands) && !footing?.portal
  if (outcome) return []
  if (recovery) return those({ battle: !recovery.done && !recovery.isSunk })
  if (game.isInDanger) return those({ ambush: isAmbushed, threat: footing, lantern: footing && lantern, stumble: hasStumbled })
  if (!free) return those({ stumble: hasStumbled, grave: marksLoot })
  return those({ portal: footing?.portal, lantern, elos: carried, multiplier: multiplier > 1, stumble: hasStumbled, grave: marksLoot })
}

// What the trainee comes upon by a mistake, before they are to refute it.
export const HURT = ['heart']

// What the trainee came upon by a trip that ended.
export const encountersAfter = ({ result, lost, isGone }) => (result === 'died' && lost && !isGone ? ['death'] : [])

// Which hints were met.
export class Hints {
  constructor(storage) {
    this.storage = storage
    const met = new Set(JSON.parse(storage.getItem(KEY) ?? '[]'))
    this.met = HINTS.filter(id => met.has(id))
  }

  // Tells whether a matter comes up for the first time.
  meet(id) {
    if (this.met.includes(id)) return false
    this.met = HINTS.filter(other => other === id || this.met.includes(other))
    this.storage.setItem(KEY, JSON.stringify(this.met))
    return true
  }

  forget() {
    this.met = []
    this.storage.removeItem(KEY)
  }
}
