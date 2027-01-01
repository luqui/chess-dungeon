export const SERVER = 'https://chess-dungeon.luqui.workers.dev'

// The { server, seller } of official games, by where the game is. Any other copy of it has no limits, and no accounts.
const SHOPS = { 'https://lukepalmer.nolamusic.org': { server: SERVER, seller: 'stripe' } }

export const shopFor = origin => SHOPS[origin] ?? null

// How many positions can be explored for free.
export const FREE_POSITIONS = 1000
