const mix = (a, b, t) => a + (b - a) * t
const ease = t => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2)
const blend = (a, b, t) => a.map((x, i) => mix(x, b[i], t))
const HIDDEN = 0.001
const isSame = (a, b) => a.size === b.size && [...a].every(([name, { numbers }]) => b.get(name)?.numbers.every((x, i) => x === numbers[i]))

// A picture is a Map from names to { from, numbers }, parents first, where `from` names the
// parent, and `numbers` say all about its looks. A morph turns the picture that shows into
// another one without a jump, whenever it is told to. What is new grows out of its nearest
// ancestor that was there, and what is gone shrinks into the nearest one that stays.
//
// `folded(numbers, ancestor)` gives the looks of something that is folded into an ancestor.
export class Morph {
  #start = new Map()
  #end = new Map()
  #from = -Infinity

  constructor(duration, folded) { Object.assign(this, { duration, folded }) }

  isDone(now) { return now >= this.#from + this.duration }

  to(picture, now, isCut = false) {
    if (!isCut && this.picture && isSame(this.picture, picture)) return
    const shown = this.at(now)
    if (isCut || !shown.size) {
      Object.assign(this, { picture })
      this.#start = this.#end = picture
      this.#from = -Infinity
      return
    }
    const foldInto = (item, target) => {
      let name = item.from
      while (name !== null && !target.has(name)) name = shown.get(name)?.from ?? picture.get(name)?.from ?? null
      return { from: item.from, numbers: name === null ? item.numbers : this.folded(item.numbers, target.get(name).numbers) }
    }
    const [start, end] = [new Map(), new Map()]
    for (const name of new Set([...shown.keys(), ...picture.keys()])) {
      const [old, next] = [shown.get(name), picture.get(name)]
      start.set(name, old ?? foldInto(next, shown))
      end.set(name, next ?? foldInto(old, picture))
    }
    Object.assign(this, { picture })
    this.#start = start
    this.#end = end
    this.#from = now
  }

  // The picture at a time.
  at(now) {
    if (this.isDone(now)) return this.picture ?? new Map()
    const t = ease(Math.max(0, (now - this.#from) / this.duration))
    if (t < HIDDEN) return this.#start
    return new Map([...this.#end].map(([name, end]) => [name, { from: end.from, numbers: blend(this.#start.get(name).numbers, end.numbers, t) }]))
  }
}
