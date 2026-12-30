// The servers of official games, by where the game is. Any other copy of it has no limits, and no accounts.
const SERVERS = {}

export const serverFor = origin => SERVERS[origin] ?? null

// How many positions can be explored for free.
export const FREE_POSITIONS = 1000
