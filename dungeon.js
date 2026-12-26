import { START, applyUci, turnOf } from './book.js'
import { levelInfo } from './levels.js'

export const LIVES = 3
// Sound moves that light the torch again after a recovery.
export const RELIGHT_MOVES = 10
// The clearance that completes a level, and how much more a fallen trainee must clear.
export const GOAL = 0.7
const GOAL_STEP = 0.1
const MAX_GOAL = 0.95
// How likely a cleared door is to be opened again, next to one that is not.
const REVISIT = 0.25
const RECORDED_PLIES = 40

// The clearance of a plan, or of any wing in it.
export const clearanceOf = ({ state, answers, rooms }) =>
  !rooms.length ? (state === 'cleared' ? 1 : 0)
  : answers ? Math.max(...rooms.map(clearanceOf))
  : rooms.reduce((sum, room) => sum + room.share * clearanceOf(room), 0)

const isCleared = ({ state, rooms }) => !rooms.length && state === 'cleared'

// The final rooms of a plan that are cleared, and were not part of a cleared room in
// an earlier one.
export function newlyCleared(before, after) {
  if (before && isCleared(before)) return []
  if (!after.rooms.length) return isCleared(after) ? [after] : []
  return after.rooms.flatMap(room => newlyCleared(before?.rooms.find(r => r.uci === room.uci), room))
}

const keysOf = history => [START, ...history.map(h => h.key)]

// The lines that one colour can meet, and how many of them the trainee has cleared.
// `predict` maps a rating and the moves so far to { uci: probability }.
//
// A door is an opponent's reply. It is open when the opponent of the level leads
// there with a chance of at least the level's cutoff, given the trainee's moves. A
// line is cleared if the last game through its final open door was won.
//
// Clearance means the chance that an opponent who only opens doors stays in cleared
// lines, when the trainee chooses the best of the answers they have given so far.
export class Dungeon {
  constructor(storage, color, predict) {
    Object.assign(this, { storage, color, predict, storageKey: `openings-dungeon-${color}` })
    const saved = JSON.parse(storage.getItem(this.storageKey) ?? '{}')
    // `rooms` maps positions to { won, end, moves }: whether the last game there was
    // won, whether it was won right there, and the trainee's moves. `replies` caches predictions
    // for this level, and `fallen` lists where lives were lost.
    this.state = { level: 1, goal: GOAL, fallen: [], rooms: {}, replies: {}, ...saved }
  }

  get level() { return levelInfo(this.state.level) }
  get goal() { return this.state.goal }
  get lives() { return LIVES - this.state.fallen.length }

  // Erases what is stored. A new Dungeon then starts at the first level.
  forget() { this.storage.removeItem(this.storageKey) }

  async clearance() { return clearanceOf(await this.plan()) }

  // The lines of this level as nested rooms, { uci, key, state, fallen, share, answers,
  // rooms }, each entered by the move `uci`.
  // - A room with `rooms` beyond it is a wing. They are the trainee's `answers` there,
  //   or the opponent's open doors.
  // - `share` is the chance of a door opening, once the trainee is there. Answers have 1.
  // - `state` is 'cleared', 'entered' or 'dark'.
  // - `fallen` tells whether a life was lost there.
  async plan() {
    const plan = await this.#wing([], START, 1)
    this.#save()
    return plan
  }

  // Records a won game. Resolves to { event: 'won' | 'rose', cleared, regained }.
  async won(history) {
    const { state } = this
    this.#mark(history, true)
    const passed = new Set(keysOf(history))
    const fallen = state.fallen.filter(key => !passed.has(key))
    const regained = state.fallen.length - fallen.length
    state.fallen = fallen
    const cleared = await this.clearance()
    const rose = cleared >= state.goal
    if (rose) this.#enter(state.level + 1, GOAL)
    this.#save()
    return { event: rose ? 'rose' : 'won', cleared, regained }
  }

  // Records a lost game, up to its losing move. Resolves to { event: 'lost' | 'fell' }.
  async lost(history) {
    const { state } = this
    this.#mark(history, false)
    state.fallen.push(await this.#lastDoor(history))
    const fell = !this.lives
    if (fell) {
      this.#enter(Math.max(1, state.level - 1), GOAL)
      state.goal = Math.min(MAX_GOAL, Math.max(GOAL, await this.clearance()) + GOAL_STEP)
    }
    this.#save()
    return { event: fell ? 'fell' : 'lost' }
  }

  // The opponent of this level, as a style.
  style = async history => {
    const line = history.map(h => h.uci)
    const key = keysOf(history).at(-1)
    const reach = await this.#reach(history)
    const doors = await this.#doors(line, key, reach)
    if (!doors.length) {
      const moves = await this.predict(this.level.rating, line)
      return Object.entries(moves).map(([uci, weight]) => ({ uci, weight }))
    }
    return Promise.all(doors.map(async ([uci, p]) => {
      const cleared = clearanceOf(await this.#wing([...line, uci], applyUci(key, uci).key, reach * p))
      return { uci, weight: p * (1 - (1 - REVISIT) * cleared) }
    }))
  }

  // The plan from a position on, reached with chance `reach`.
  async #wing(line, key, reach, share = 1) {
    const { rooms, fallen } = this.state
    const room = rooms[key]
    const answers = turnOf(key) === this.color
    const wing = {
      uci: line.at(-1) ?? null, key, share, answers, rooms: [], fallen: fallen.includes(key),
      state: room?.won ? 'cleared' : room ? 'entered' : 'dark',
    }
    const entrance = key === START && !answers
    if (!(room || entrance) || room?.end || line.length >= RECORDED_PLIES) return wing
    const beyond = (uci, chance, part) => this.#wing([...line, uci], applyUci(key, uci).key, chance, part)
    if (answers) {
      wing.rooms = await Promise.all(room.moves.map(uci => beyond(uci, reach, 1)))
      return wing
    }
    const doors = await this.#doors(line, key, reach)
    const total = doors.reduce((sum, [, p]) => sum + p, 0)
    wing.rooms = await Promise.all(doors.map(([uci, p]) => beyond(uci, reach * p, p / total)))
    return wing
  }

  async #doors(line, key, reach) {
    const { cutoff } = this.level
    return reach < cutoff ? [] : (await this.#replies(line, key)).filter(([, p]) => p * reach >= cutoff)
  }

  // The replies that could ever be open at this level, as [uci, probability].
  async #replies(line, key) {
    const { replies } = this.state
    if (!replies[key]) {
      const { rating, cutoff } = this.level
      const moves = Object.entries(await this.predict(rating, line))
      replies[key] = moves.filter(([, p]) => p >= cutoff).map(([uci, p]) => [uci, Number(p.toFixed(4))])
    }
    return replies[key]
  }

  async #reach(history) {
    let reach = 1
    for (const [i, { from, uci }] of history.entries()) {
      if (turnOf(from) === this.color) continue
      const doors = await this.#doors(history.slice(0, i).map(h => h.uci), from, reach)
      reach *= doors.find(([move]) => move === uci)?.[1] ?? 0
    }
    return reach
  }

  // The position where the last open door led, or where the game ended before that.
  async #lastDoor(history) {
    const keys = keysOf(history)
    for (const [i, key] of keys.entries()) {
      if (turnOf(key) === this.color) continue
      const before = history.slice(0, i)
      if (!(await this.#doors(before.map(h => h.uci), key, await this.#reach(before))).length) return key
    }
    return keys.at(-1)
  }

  #mark(history, won) {
    const { rooms } = this.state
    keysOf(history).slice(0, RECORDED_PLIES + 1).forEach((key, i) => {
      const room = (rooms[key] ??= { won: false, end: false, moves: [] })
      const move = history[i]?.uci
      if (move && turnOf(key) === this.color && !room.moves.includes(move)) room.moves.push(move)
      Object.assign(room, { won, end: won && !move })
    })
  }

  #enter(level, goal) { Object.assign(this.state, { level, goal, fallen: [], replies: {} }) }
  #save() { this.storage.setItem(this.storageKey, JSON.stringify(this.state)) }
}
