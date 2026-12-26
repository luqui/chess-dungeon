import { RATINGS } from './maia.js'

const NAMES = [
  'The Open File', 'The Back Rank', 'The Hanging Pawns', 'The Outpost', 'The Long Diagonal', 'The Windmill',
  'The Dragon', 'The Fortress', 'Zugzwang',
]
// From torchlight at the entrance to the cold far below.
const HUES = [44, 32, 18, 350, 325, 295, 265, 235, 205]

// Levels go on forever. The opponent of each is stronger, up to the strongest there
// is, and leads into lines down to a chance of `cutoff`.
export function levelInfo(number) {
  const i = Math.min(number, RATINGS.length) - 1
  return { number, name: NAMES[i], hue: HUES[i], rating: RATINGS[i], cutoff: 0.1 * 0.75 ** (number - 1) }
}
