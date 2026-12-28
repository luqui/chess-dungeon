// How the opponents of levels are rated, in rapid on Chess.com.
export const RATINGS = [900, 1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800]

const NAMES = [
  'The Open File', 'The Back Rank', 'The Hanging Pawns', 'The Outpost', 'The Long Diagonal', 'The Windmill',
  'The Dragon', 'The Fortress', 'The Poisoned Pawn', 'Zugzwang',
]
// From torchlight at the entrance to the cold far below. Red is for danger only.
const HUES = [50, 39, 27, 312, 290, 270, 248, 226, 208, 192]

export const LEVELS = NAMES.length

// Levels go on forever. The opponent of each is stronger, up to the strongest there
// is, and leads into lines down to a chance of `cutoff`.
export function levelInfo(number) {
  const i = Math.min(number, RATINGS.length) - 1
  return { number, name: NAMES[i], hue: HUES[i], rating: RATINGS[i], cutoff: 0.1 * 0.75 ** (number - 1) }
}
