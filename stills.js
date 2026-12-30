// Calls `act` whenever the page is seen again. The system may drop what is on canvases while it is hidden.
export function whenSeenAgain(act) {
  globalThis.document?.addEventListener?.('visibilitychange', () => { if (document.visibilityState === 'visible') act() })
}

// Pictures that are painted once and then only moved. Drawing one is the same as `paint(context)` within its box, but
// that the alpha of the context counts for the picture as a whole.
export class Stills {
  #known = new Map()

  // It keeps no more than the `most` that were drawn last.
  constructor(most = 64) {
    this.most = most
    whenSeenAgain(() => this.#known.clear())
  }

  // The `id` has to tell all that `paint` depends on. There are `scale` pixels to a unit, and the picture is sharpest where the
  // context has as many, and its origin on a whole one.
  draw(context, id, scale, { x, y, width, height }, paint) {
    const [left, top] = [x, y].map(at => Math.floor(at * scale))
    const [right, bottom] = [x + width, y + height].map(at => Math.ceil(at * scale))
    const key = `${scale} ${id}`
    let still = this.#known.get(key)
    if (!still) {
      still = Object.assign(document.createElement('canvas'), { width: right - left, height: bottom - top })
      const own = still.getContext('2d')
      own.setTransform(scale, 0, 0, scale, -left, -top)
      paint(own)
    }
    this.#known.delete(key)
    this.#known.set(key, still)
    if (this.#known.size > this.most) this.#known.delete(this.#known.keys().next().value)
    context.drawImage(still, left / scale, top / scale, (right - left) / scale, (bottom - top) / scale)
  }
}
