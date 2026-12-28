export const RATINGS = [1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800, 1900]

const NAMES = [
  'The Open File', 'The Back Rank', 'The Hanging Pawns', 'The Outpost', 'The Long Diagonal', 'The Windmill',
  'The Dragon', 'The Fortress', 'Zugzwang',
]
// From torchlight at the entrance to the cold far below. Red is for danger only.
const HUES = [50, 39, 27, 312, 290, 270, 248, 222, 192]

export const LEVELS = NAMES.length

// The rating of players who are `ahead` of others, as far as there are any.
export const ratingAbove = (rating, ahead) => Math.min(rating + ahead, RATINGS.at(-1))

// Levels go on forever. The opponent of each is stronger, up to the strongest there
// is, and leads into lines down to a chance of `cutoff`.
export function levelInfo(number) {
  const i = Math.min(number, RATINGS.length) - 1
  return { number, name: NAMES[i], hue: HUES[i], rating: RATINGS[i], cutoff: 0.1 * 0.75 ** (number - 1) }
}
