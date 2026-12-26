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

class Picture {
  globalAlpha = 1
  #saved = []
  #points = []

  constructor(canvas, { width, height }) {
    Object.assign(this, { canvas, columns: Math.ceil(width / CELL), rows: Math.ceil(height / CELL) })
    this.clearRect()
  }
  clearRect() { this.cells = new Float64Array(2 * this.columns * this.rows) }
  setTransform() {}
  save() { this.#saved.push(this.globalAlpha) }
  restore() { this.globalAlpha = this.#saved.pop() }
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
  fill() {
    if (!this.#points.length) return
    const [xs, ys] = [0, 1].map(i => this.#points.map(point => point[i]))
    this.#paint(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys))
  }
  #paint(left, top, right, bottom) {
    const { light, alpha } = toneOf(this.fillStyle)
    const covered = (from, to, i) => Math.max(0, Math.min(to, (i + 1) * CELL) - Math.max(from, i * CELL)) / CELL
    for (let row = Math.max(0, Math.floor(top / CELL)); row < Math.min(this.rows, bottom / CELL); row++) {
      for (let column = Math.max(0, Math.floor(left / CELL)); column < Math.min(this.columns, right / CELL); column++) {
        const share = alpha * this.globalAlpha * covered(left, right, column) * covered(top, bottom, row)
        const i = 2 * (row * this.columns + column)
        this.cells[i] = this.cells[i] * (1 - share) + light * share
        this.cells[i + 1] = this.cells[i + 1] * (1 - share) + share
      }
    }
  }
}

// `element` is a map as MapView takes it, and `run(ms)` draws a frame. It returns the
// picture, or null when none was asked for.
export function fakeScreen(panel) {
  let now = 0
  let frame = null
  const image = { putImageData() {}, createImageData: (width, height) => ({ data: new Uint8ClampedArray(4 * width * height) }) }
  Object.assign(globalThis, {
    window: { devicePixelRatio: 1 },
    document: { createElement: () => ({ getContext: () => image, toDataURL: () => '' }) },
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: draw => { frame = draw; return 1 },
  })
  performance.now = () => now
  const layers = ['.deep', '.seen'].map(name => [name, new Picture({}, panel)])
  const place = { left: 0, top: 0, ...panel }
  return {
    element: {
      getBoundingClientRect: () => place, style: { setProperty() {} },
      querySelector: name => ({ getContext: () => new Map(layers).get(name) }),
    },
    run(ms) {
      now += ms
      const draw = frame
      frame = null
      draw?.(now)
      return draw && layers.flatMap(([, picture]) => [...picture.cells])
    },
  }
}
