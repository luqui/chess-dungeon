// More halls than this are not worth walking through.
const FARTHEST = 8

const isSame = (a, b) => a.length === b.length && a.every((move, i) => move === b[i])

// The halls from one to another, both included. Lines stand for halls. The way leads up to where the lines part.
export function route(from, to) {
  let shared = 0
  while (shared < from.length && shared < to.length && from[shared] === to[shared]) shared++
  const up = Array.from({ length: from.length - shared }, (_, i) => from.slice(0, from.length - i))
  return [...up, ...Array.from({ length: to.length - shared + 1 }, (_, i) => to.slice(0, shared + i))]
}

// Someone who walks through halls, one at a time, to wherever they were last told to go. They
// never jump, but for places that are too far. The farther it still is, the faster they are.
export class Walk {
  #stops = null
  #part = 0

  constructor(duration) { this.duration = duration }

  get isDone() { return !this.#stops || this.#stops.length === 1 }

  // The halls that they still pass, from the one that they left.
  get stops() { return this.#stops }

  // The hall that they left, the one they come to next, and how much of the way there is behind them, from 0 to 1.
  get place() { return { from: this.#stops[0], to: this.#stops[1] ?? this.#stops[0], part: this.#part } }

  go(line, isCut = false) {
    if (isCut || !this.#stops) return this.#stop(line)
    const [last, next = last] = this.#stops
    const way = route(next, line)
    if (way.length > FARTHEST) return this.#stop(line)
    const isMoving = next !== last
    if (isMoving && way.length > 1 && isSame(way[1], last)) {
      this.#stops = way
      this.#part = 1 - this.#part
    } else this.#stops = isMoving ? [last, ...way] : way
  }

  #stop(line) {
    this.#stops = [line]
    this.#part = 0
  }

  advance(ms) {
    while (ms > 0 && !this.isDone) {
      const speed = Math.max(1, (this.#stops.length - 1 - this.#part) / 1.5) / this.duration
      const left = (1 - this.#part) / speed
      if (ms < left) {
        this.#part += ms * speed
        return
      }
      ms -= left
      this.#stops.shift()
      this.#part = 0
    }
  }
}
