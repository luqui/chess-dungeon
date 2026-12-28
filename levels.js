// The rating at which a level opens, in rapid on Chess.com.
const FIRST = 900
const APART = 100
const ratingOf = number => FIRST + (number - 1) * APART

const NAMES = [
  'The Open File', 'The Back Rank', 'The Hanging Pawns', 'The Outpost', 'The Long Diagonal', 'The Windmill',
  'The Dragon', 'The Fortress', 'The Poisoned Pawn', 'Zugzwang',
]
// From torchlight at the entrance to the cold far below. Red is for danger only.
const HUES = [50, 39, 27, 312, 290, 270, 248, 226, 208, 192]

export const LEVELS = NAMES.length
export const RATINGS = NAMES.map((_, i) => ratingOf(i + 1))

// Levels go on forever. They mark how far the trainee has come. How hard the dungeon is
// depends on their strength alone.
export function levelInfo(number) {
  const i = Math.min(number, LEVELS) - 1
  return { number, name: NAMES[i], hue: HUES[i], rating: ratingOf(number) }
}

// An opponent with a rating leads into lines down to a chance of `cutoff`.
export const opponentAt = rating => ({ rating, cutoff: 0.1 * 0.75 ** ((rating - FIRST) / APART) })
