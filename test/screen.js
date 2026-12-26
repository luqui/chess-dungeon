// A page without a browser, whose canvases keep a coarse picture of what is drawn on them:
// how light and how opaque each square of `CELL` pixels is.
const CELL = 10

function toneOf(color) {
  if (color.startsWith('#')) {
    const wide = color.length > 4 ? 2 : 1
    const part = i => parseInt(color.slice(1 + i * wide, 1 + (i + 1) * wide).padEnd(2, color[1 + i * wide]), 16)
    return { light: (part(0) + part(1) + part(2)) / 765, alpha: 1 }
  }
  const [a, b, c, alpha = 1] = color.match(/[\d.]+/g).map(Number)
  return { light: color.startsWith('hsl') ? c / 100 : (a + b + c) / 765, alpha }
}

// The places of the loot that was drawn, on any canvas.
let loot = []
// How many shapes were drawn, on any canvas.
let drawn = 0

class Picture {
  globalAlpha = 1
  fillStyle = '#000'
  globalCompositeOperation = 'source-over'
  #saved = []
  #points = []

  constructor(canvas) {
    this.canvas = canvas
    this.clearRect()
  }
  clearRect() {
    Object.assign(this, { columns: Math.ceil(this.canvas.width / CELL), rows: Math.ceil(this.canvas.height / CELL) })
    this.cells = new Float64Array(2 * this.columns * this.rows)
  }
  setTransform() {}
  save() { this.#saved.push([this.globalAlpha, this.globalCompositeOperation]) }
  restore() { [this.globalAlpha, this.globalCompositeOperation] = this.#saved.pop() }
  beginPath() { this.#points = [] }
  closePath() {}
  moveTo(x, y) { this.#points.push([x, y]) }
  lineTo(x, y) { this.#points.push([x, y]) }
  rect(x, y, width, height) { this.#points.push([x, y], [x + width, y + height]) }
  roundRect() {}
  arc() {}
  stroke() {}
  strokeText() {}
  measureText(text) { return { width: 0.5 * parseFloat(this.font) * text.length } }
  fillText(text, x, y) {
    const [width, height] = [this.measureText(text).width, parseFloat(this.font)]
    this.#paint(x - width / 2, y - height / 2, x + width / 2, y + height / 2)
  }
  fillRect(x, y, width, height) { this.#paint(x, y, x + width, y + height) }
  drawImage({ picture, isLoot }, left, top, width, height) {
    if (isLoot) loot.push([left + width / 2, top + height / 2])
    const [w, h] = [width / picture.columns, height / picture.rows]
    // For each row or column here, how much each of those in the picture has of it.
    const partsOf = (start, size, count, here) => Array.from({ length: here }, (_, i) => {
      const [a, b] = [Math.max(0, (i * CELL - start) / size), Math.min(count, ((i + 1) * CELL - start) / size)]
      return Array.from({ length: Math.max(0, Math.ceil(b) - Math.floor(a)) }, (_, k) => {
        const from = Math.floor(a) + k
        return [from, (Math.min(b, from + 1) - Math.max(a, from)) / (b - a)]
      })
    })
    const columns = partsOf(left, w, picture.columns, this.columns)
    const rows = partsOf(top, h, picture.rows, this.rows)
    this.#cover(left, top, left + width, top + height, (column, row) => {
      let [light, alpha] = [0, 0]
      for (const [y, a] of rows[row]) {
        for (const [x, b] of columns[column]) {
          const i = 2 * (y * picture.columns + x)
          light += a * b * picture.cells[i]
          alpha += a * b * picture.cells[i + 1]
        }
      }
      return [light, alpha]
    })
  }
  fill() {
    drawn++
    if (!this.#points.length) return
    const [xs, ys] = [0, 1].map(i => this.#points.map(point => point[i]))
    this.#paint(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys))
  }
  #paint(left, top, right, bottom) {
    const { light, alpha } = toneOf(this.fillStyle)
    this.#cover(left, top, right, bottom, () => [light * alpha, alpha])
  }
  // Lays a picture over a box, given by its light, already dimmed by its opacity, and its opacity.
  #cover(left, top, right, bottom, look) {
    const covered = (from, to, i) => Math.max(0, Math.min(to, (i + 1) * CELL) - Math.max(from, i * CELL)) / CELL
    for (let row = Math.max(0, Math.floor(top / CELL)); row < Math.min(this.rows, bottom / CELL); row++) {
      for (let column = Math.max(0, Math.floor(left / CELL)); column < Math.min(this.columns, right / CELL); column++) {
        const share = this.globalAlpha * covered(left, right, column) * covered(top, bottom, row)
        if (!share) continue
        const [light, alpha] = look(column, row).map(x => x * share)
        const i = 2 * (row * this.columns + column)
        const kept = this.globalCompositeOperation === 'lighter' ? 1 : 1 - alpha
        const added = this.globalCompositeOperation === 'destination-out' ? 0 : 1
        this.cells[i] = this.cells[i] * kept + light * added
        this.cells[i + 1] = this.cells[i + 1] * kept + alpha * added
      }
    }
  }
}

export function makeCanvas({ width = 0, height = 0 } = {}) {
  const canvas = { width, height, getContext: () => (canvas.picture ??= new Picture(canvas)) }
  return canvas
}

// `element` is a map as MapView takes it, and `run(ms)` draws a frame. It returns the
// picture, or null when none was asked for. `resize(size)` changes the size
// of the element, whose `canvases` it also gives. `drawn()` counts the shapes drawn since it was last asked,
// and `loot()` gives the places of loot, which are pictures marked `isLoot`.
export function fakeScreen(panel) {
  let now = 0
  let frame = null
  const observers = []
  Object.assign(globalThis, {
    window: { devicePixelRatio: 1 },
    document: { createElement: () => makeCanvas() },
    matchMedia: () => ({ matches: false }),
    ResizeObserver: class {
      constructor(notice) { this.notice = notice }
      observe() { observers.push(this.notice) }
    },
    requestAnimationFrame: draw => { frame = draw; return 1 },
  })
  performance.now = () => now
  const layers = ['.deep', '.seen'].map(name => [name, makeCanvas(panel)])
  let place = { left: 0, top: 0, ...panel }
  return {
    element: {
      getBoundingClientRect: () => place, style: { setProperty() {} },
      querySelector: name => new Map(layers).get(name),
    },
    resize(size) {
      place = { ...place, ...size }
      observers.forEach(notice => notice())
    },
    canvases: layers.map(([, canvas]) => canvas),
    loot() {
      const places = loot
      loot = []
      return places
    },
    drawn() {
      const count = drawn
      drawn = 0
      return count
    },
    run(ms) {
      now += ms
      const draw = frame
      frame = null
      draw?.(now)
      return draw && layers.flatMap(([, { picture }]) => [...picture.cells])
    },
  }
}
