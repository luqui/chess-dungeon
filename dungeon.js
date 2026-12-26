import { START } from './book.js'
import { RATINGS } from './maia.js'

const STORAGE_KEY = 'openings-dungeon'
const NAMES = [
  'The Open File', 'The Back Rank', 'The Hanging Pawns', 'The Outpost', 'The Long Diagonal', 'The Windmill',
  'The Dragon', 'The Fortress', 'Zugzwang',
]

export const FLOORS = RATINGS.map((rating, i) => ({ number: i + 1, name: NAMES[i], rating }))
export const WINS_TO_DESCEND = 3
// Sound moves that light the torch again after a recovery.
export const RELIGHT_MOVES = 10

// How far down the trainee has got. Each floor has a stronger opponent, and
// `wins` counts towards the stairs to the next. A blockader blocks them until a game
// is won through its position: { color, key, line, move }, where playing `move`
// after `line` lost a game.
export class Dungeon {
  constructor(storage) {
    this.storage = storage
    const { depth = 0, wins = 0, blockaders = {} } = JSON.parse(storage.getItem(STORAGE_KEY) ?? '{}')
    Object.assign(this, { depth, wins, blockaders })
  }

  get floor() { return FLOORS[this.depth] }
  get blockader() { return this.blockaders[this.depth] ?? null }

  // Returns 'won', 'descended', or 'cleared' for winning through the last floor.
  won(color, history) {
    const passed = new Set(history.map(h => h.from))
    for (const [depth, blockader] of Object.entries(this.blockaders)) {
      if (blockader.color === color && passed.has(blockader.key)) delete this.blockaders[depth]
    }
    this.wins++
    if (this.wins < WINS_TO_DESCEND) return this.#save('won')
    if (this.blockader) {
      this.wins = WINS_TO_DESCEND - 1
      return this.#save('won')
    }
    this.wins = 0
    if (this.depth === FLOORS.length - 1) return this.#save('cleared')
    this.depth++
    return this.#save('descended')
  }

  // Takes the history up to the losing move. Returns 'fell', or 'stayed' on the
  // top floor. After a fall, beating the blockader is enough to climb back down.
  lost(color, history, { uci, san }) {
    const fell = this.depth > 0
    if (fell) this.depth--
    this.wins = fell ? WINS_TO_DESCEND - 1 : 0
    this.blockaders[this.depth] = {
      color, key: history.at(-1)?.key ?? START, line: history.map(h => h.uci), move: { uci, san },
    }
    return this.#save(fell ? 'fell' : 'stayed')
  }

  #save(event) {
    const { depth, wins, blockaders } = this
    this.storage.setItem(STORAGE_KEY, JSON.stringify({ depth, wins, blockaders }))
    return event
  }
}
