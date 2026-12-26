import { boxIn } from './atlas.js'

const clamp = t => Math.min(1, Math.max(0, t))
const mix = (a, b, t) => a + (b - a) * t
// Plates that are finer than this by less than a hair count as equally fine.
const HAIR = 1e-4

// How visible a plate is above another. They are given by their depths: how many times
// finer than the view they are, as a logarithm. The one that is closer to the view shows more.
function clarity(depth, below) {
  if (depth <= 0 || depth === below) return 1
  return clamp(-below / (depth - below))
}

// Plates are pictures of views, on some layers, from which the views between them are
// shown: enlarged or shrunk to where they belong, and fading from one to the next.
// - `add` keeps a picture, given by its canvases, from a time on. It fades in within `fade`.
// - `show` draws a view at a time. It is told the size of a picture, in the units of the view.
export class Plates {
  #plates = []
  #spare = []

  constructor(contexts, fade) { Object.assign(this, { contexts, fade }) }

  get isEmpty() { return !this.#plates.length }

  // An empty picture of the size of the panel, to be drawn on and added.
  blank() {
    return this.#spare.pop() ?? this.contexts.map(({ canvas: { width, height } }) => {
      const canvas = document.createElement('canvas')
      Object.assign(canvas, { width, height })
      return canvas.getContext('2d')
    })
  }

  add(view, picture, now) { this.#plates.push({ view, picture, since: this.isEmpty ? -Infinity : now }) }

  // Whether the last plate that was added has faded in.
  isSettled(now) { return this.isEmpty || now >= this.#plates.at(-1).since + this.fade }

  keepLast() { this.#spare.push(...this.#plates.splice(0, this.#plates.length - 1).map(plate => plate.picture)) }

  // Forgets everything, for a panel of another size.
  clear() { [this.#plates, this.#spare] = [[], []] }

  show(view, now, { width, height }) {
    const plates = this.#plates.map(({ view: { wing, box }, picture, since }) => {
      const place = boxIn(view, wing)
      const zoom = place.width / box.width
      return {
        picture, age: clamp((now - since) / this.fade), depth: -Math.round(Math.log(zoom) / HAIR) * HAIR,
        at: [place.x - box.x * zoom, place.y - box.y * zoom, width * zoom, height * zoom],
      }
    }).sort((a, b) => a.depth - b.depth)
    plates.forEach(({ picture, age, depth, at }, i) => {
      const share = age * plates.slice(0, i).reduce((sum, below) => mix(sum, clarity(depth, below.depth), below.age), 1)
      if (share) this.contexts.forEach((context, layer) => fadeTo(context, picture[layer].canvas, at, share))
    })
  }
}

// Replaces a share of what is at a place with a picture.
function fadeTo(context, canvas, at, share) {
  context.save()
  context.globalAlpha = share
  context.globalCompositeOperation = 'destination-out'
  context.fillRect(...at)
  context.globalCompositeOperation = 'lighter'
  context.drawImage(canvas, ...at)
  context.restore()
}
