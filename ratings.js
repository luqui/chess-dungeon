// Ratings in the game are those of rapid on Chess.com. Players with one of them have about this
// rating in blitz on Lichess, by the survey at https://chessgoals.com/rating-comparison/ (July 2026),
// which compares both to blitz on Chess.com.
const SAME_PLAYERS = [
  [815, 1090], [995, 1225], [1170, 1360], [1340, 1490], [1500, 1620], [1655, 1755],
  [1800, 1885], [1935, 2015], [2055, 2145], [2165, 2275], [2260, 2410],
]

// Goes straight between the ratings that are known, and stays at the last one beyond them.
export function lichessBlitz(rating) {
  const [lowest, highest] = [SAME_PLAYERS[0], SAME_PLAYERS.at(-1)]
  if (rating <= lowest[0]) return lowest[1]
  if (rating >= highest[0]) return highest[1]
  const i = SAME_PLAYERS.findIndex(([rapid]) => rapid > rating)
  const [[x0, y0], [x1, y1]] = [SAME_PLAYERS[i - 1], SAME_PLAYERS[i]]
  return y0 + (y1 - y0) * (rating - x0) / (x1 - x0)
}
