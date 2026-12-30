import { clamp, ease, mix } from './blend.js'
import { winPercent } from './book.js'

// How bright the lantern of the trainee burns: from OUT, through FULL where they stand level, to MAGICAL.
export const [OUT, FULL, MAGICAL] = [0, 1, 2]
// The evals at which it is out, and magical.
const [LOST, STRONG] = [-500, 300]
// Below this it is low, and time to think of going home.
const LOW = 0.5

const CHANGE_MS = 1600
// A fall by less than this does not make it gutter.
const SLIGHT = 0.08

// The glow for how the trainee stands. It is even in expected score on either side of level.
export function glowAt(cp) {
  const [lost, level, strong, here] = [LOST, 0, STRONG, cp].map(winPercent)
  return here < level ? clamp((here - lost) / (level - lost), OUT, FULL) : FULL + clamp((here - level) / (strong - level), 0, 1)
}

export const isLow = cp => glowAt(cp) < LOW
export const isOut = cp => glowAt(cp) === OUT

const HUES = [[OUT, [104, 104, 132]], [0.5, [214, 124, 76]], [FULL, [255, 176, 96]], [1.5, [255, 232, 196]], [MAGICAL, [150, 196, 255]]]

function hueOf(glow) {
  const next = Math.max(1, HUES.findIndex(([at]) => at >= glow))
  const [[low, from], [high, to]] = [HUES[next - 1], HUES[next]]
  return from.map((part, i) => Math.round(mix(part, to[i], (glow - low) / (high - low)))).join(',')
}

// What a glow does to the scene. `reach` and `dusk` scale how far its light goes and how bright it is beyond, `rgb` is its colour, and
// `magic` goes from 0 to 1.
export const lightOf = glow => ({
  reach: mix(0.4, 1, Math.min(glow, FULL)) + 0.35 * Math.max(0, glow - FULL),
  dusk: mix(0.45, 1, Math.min(glow, FULL)) + 0.25 * Math.max(0, glow - FULL),
  rgb: hueOf(glow), magic: Math.max(0, glow - FULL),
})

// A flame that takes its time to change. Times are in milliseconds, by any one clock.
export class Flame {
  #from = FULL
  #to = FULL
  #since = -Infinity

  go(glow, now, isCut = false) {
    if (glow === this.#to && !isCut) return
    if (isCut) this.#start(glow, glow, -Infinity)
    else this.#start(this.at(now).glow, glow, now)
  }

  #start(from, to, since) {
    this.#from = from
    this.#to = to
    this.#since = since
  }

  isSettled(now) { return now - this.#since >= CHANGE_MS }

  // `gutter` tells how unsteady it is, from 0 to 1.
  at(now) {
    const part = clamp((now - this.#since) / CHANGE_MS, 0, 1)
    return { glow: part === 1 ? this.#to : mix(this.#from, this.#to, ease(part)), gutter: this.#from - this.#to > SLIGHT ? 1 - part : 0 }
  }
}
