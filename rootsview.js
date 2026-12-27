import { drawHeap } from './loot.js'
import { Morph } from './morph.js'
import { layoutRoots, stepAt } from './roots.js'

const TRAVEL_MS = 900
const FONT = 'Palatino, Georgia, serif'
const REACH = 30
const HEAP = 30
const MARGIN = { top: 26, side: 16, bottom: 12 }

const COLORS = {
  town: [169, 200, 240], trail: [255, 224, 160], here: [255, 243, 210], cleared: [246, 172, 52], seen: [176, 112, 58], dark: [150, 134, 110],
  danger: [255, 92, 66], barred: [104, 62, 56],
}
const css = ([r, g, b], alpha = 1) => `rgb(${r.toFixed()} ${g.toFixed()} ${b.toFixed()} / ${alpha.toFixed(3)})`
const mixed = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t)

// The looks of a root as numbers, for a Morph: its end, its bends, width, colour, opacity, glow and tip.
const numbersOf = ({ x, y, bends: [a, b] }, { width, color, alpha, glow, tip }) => [x, y, a.x, a.y, b.x, b.y, width, ...color, alpha, glow, tip]
const looksOf = ([x, y, ax, ay, bx, by, width, r, g, b, alpha, glow, tip]) => ({ x, y, ax, ay, bx, by, width, color: [r, g, b], alpha, glow, tip })
const folded = (numbers, [x, y]) => [x, y, x, y, x, y, numbers[6], ...numbers.slice(7, 10), 0, 0, 0]

// Shows the game tree as roots that glow where the trainee has cleared them, on two canvases
// with fog between: what is dark below it, and what is known above.
export class RootsView {
  #morph = new Morph(TRAVEL_MS, folded)
  #frame = null
  #shown = null
  #highlight = null

  constructor(element, ways) {
    Object.assign(this, { element, ways })
    this.deep = element.querySelector('.deep').getContext('2d')
    this.seen = element.querySelector('.seen').getContext('2d')
    new ResizeObserver(() => this.#shown && this.show(this.#shown)).observe(element)
  }

  // - `line`, `movesFrom`, `isCleared` and `doors` are as for layoutRoots.
  // - `focus` is the element whose place on the page is clear.
  // - `isDanger` tells whether the way back is barred.
  // - `isRoom(ply)` tells whether the trainee is to move there, and `sans` are the moves in words.
  // - `isAsking` tells whether the dark ways ahead are good moves to be found.
  // - `graves` are where loot was dropped, as { line }.
  show(shown) {
    if (this.#shown?.line.join() !== shown.line.join()) this.#highlight = null
    this.#shown = shown
    const { width, height, left, top } = this.element.getBoundingClientRect()
    if (!width || !height) return
    const isResized = this.panel?.width !== width || this.panel?.height !== height
    if (isResized) this.#resize(width, height)
    const place = shown.focus.getBoundingClientRect()
    const area = {
      x: place.x - left + MARGIN.side, y: place.y - top + MARGIN.top,
      width: place.width - 2 * MARGIN.side, height: Math.max(40, place.height - MARGIN.top - MARGIN.bottom),
    }
    this.nodes = layoutRoots(this.ways, { ...shown, area })
    const picture = new Map([...this.nodes].map(([id, node]) => [id, { from: node.from, numbers: numbersOf(node, this.#looks(id, node)) }]))
    this.#morph.to(picture, performance.now(), isResized || matchMedia('(prefers-reduced-motion: reduce)').matches)
    this.#request()
  }

  // The step that a place on the page stands for, as in roots.js.
  stepAt(clientX, clientY) {
    if (!this.nodes || !this.#morph.isDone(performance.now())) return null
    const { left, top } = this.element.getBoundingClientRect()
    return stepAt(this.nodes, this.#shown.line, { x: clientX - left, y: clientY - top }, REACH)
  }

  highlight(step) {
    this.#highlight = step
    this.#request()
  }

  #looks(id, { part, kind, level }) {
    const { line, isDanger, isRoom } = this.#shown
    if (part === 'trail') {
      const ply = id ? id.split(' ').length : 0
      const isHere = ply === line.length
      const color = isDanger ? (isHere ? COLORS.danger : COLORS.barred)
        : !ply ? COLORS.town : isHere ? COLORS.here : mixed(COLORS.town, COLORS.trail, Math.min(1, ply / 3))
      return { width: 5, color, alpha: 1, glow: isDanger && !isHere ? 0.1 : 1, tip: isHere ? 10 : !ply ? 6 : isRoom(ply) ? 4.5 : 0 }
    }
    const size = part === 'fan' ? 1 : 0.7
    const width = size * Math.max(0.7, (kind === 'dark' ? 2 : 4.2) * 0.74 ** (level - 1))
    const color = COLORS[kind]
    if (kind === 'dark') return { width, color, alpha: 0.75 * 0.9 ** level, glow: 0, tip: 0 }
    return { width, color, alpha: kind === 'cleared' ? 0.95 : 0.8, glow: kind === 'cleared' ? 0.7 : 0.15, tip: kind === 'cleared' ? 1.7 : 1.2 }
  }

  #resize(width, height) {
    const density = window.devicePixelRatio || 1
    this.panel = { width, height }
    for (const context of [this.deep, this.seen]) {
      context.canvas.width = Math.round(width * density)
      context.canvas.height = Math.round(height * density)
      context.setTransform(density, 0, 0, density, 0, 0)
    }
  }

  #request() {
    this.#frame ??= requestAnimationFrame(() => {
      this.#frame = null
      const now = performance.now()
      this.#draw(this.#morph.at(now), this.#morph.isDone(now))
      if (!this.#morph.isDone(now)) this.#request()
    })
  }

  #draw(picture, isStill) {
    const { deep, seen, panel } = this
    for (const context of [deep, seen]) {
      context.clearRect(0, 0, panel.width, panel.height)
      context.lineCap = 'round'
    }
    const items = [...picture].map(([id, { from, numbers }]) => ({ id, from, ...looksOf(numbers) }))
    const at = new Map(items.map(item => [item.id, item]))
    // What is on the trail comes last, on top.
    items.sort((a, b) => a.width - b.width)
    for (const item of items) {
      const start = at.get(item.from)
      if (!start) continue
      const node = this.nodes.get(item.id)
      const context = node?.kind === 'dark' ? deep : seen
      const isLit = this.#isHighlighted(node)
      const stroke = (width, style) => {
        context.lineWidth = width
        context.strokeStyle = style
        context.beginPath()
        context.moveTo(start.x, start.y)
        context.bezierCurveTo(item.ax, item.ay, item.bx, item.by, item.x, item.y)
        context.stroke()
      }
      if (item.glow > 0.02) {
        stroke(item.width * 4.5, css(item.color, 0.07 * item.glow * item.alpha))
        stroke(item.width * 2.4, css(item.color, 0.16 * item.glow * item.alpha))
      }
      stroke(item.width + (isLit ? 1.2 : 0), css(isLit ? mixed(item.color, [255, 255, 255], 0.5) : item.color, item.alpha))
    }
    for (const item of items) if (item.tip * item.alpha > 0.05) this.#drawTip(item)
    const here = this.nodes.get(this.#shown.line.join(' '))
    if (!isStill) return
    seen.lineWidth = 1.5
    seen.strokeStyle = css(this.#shown.isDanger ? COLORS.danger : COLORS.here, 0.9)
    seen.beginPath()
    seen.arc(here.x, here.y, 17, 0, 2 * Math.PI)
    seen.stroke()
    this.#drawGraves()
    this.#drawLabels()
  }

  #isHighlighted(node) {
    const step = this.#highlight
    if (!step || !node) return false
    return step.back ? node.part === 'trail' : !!step.uci && node.part === 'fan' && node.door === step.uci
  }

  #drawTip({ x, y, tip, color, alpha, glow }) {
    const { seen } = this
    const reach = tip * (tip > 8 ? 6 : 4.5)
    if (glow > 0.02) {
      const halo = seen.createRadialGradient(x, y, 0, x, y, reach)
      halo.addColorStop(0, css(color, 0.5 * glow * alpha))
      halo.addColorStop(1, css(color, 0))
      seen.fillStyle = halo
      seen.fillRect(x - reach, y - reach, 2 * reach, 2 * reach)
    }
    seen.fillStyle = css(mixed(color, [255, 255, 255], 0.35 * glow), alpha)
    seen.beginPath()
    seen.arc(x, y, tip, 0, 2 * Math.PI)
    seen.fill()
  }

  // Marks dropped loot, at the nearest place to it that shows.
  #drawGraves() {
    for (const { line } of this.#shown.graves ?? []) {
      let end = line.length
      while (!this.nodes.has(line.slice(0, end).join(' '))) end--
      const { x, y } = this.nodes.get(line.slice(0, end).join(' '))
      drawHeap(this.seen, x, y, HEAP)
    }
  }

  #write(text, x, y, size, color, align = 'center') {
    const { seen } = this
    Object.assign(seen, { font: `${size}px ${FONT}`, textAlign: align, textBaseline: 'middle', lineJoin: 'round', lineWidth: 5, strokeStyle: 'rgb(12 10 8 / 0.85)', fillStyle: color })
    seen.strokeText(text, x, y)
    seen.fillText(text, x, y)
  }

  #drawLabels() {
    const { line, sans, isRoom, isAsking, isDanger } = this.#shown
    let last = Infinity
    const labels = []
    for (let ply = line.length; ply >= 0; ply--) {
      if (ply && !isRoom(ply)) continue
      const node = this.nodes.get(line.slice(0, ply).join(' '))
      const isHere = ply === line.length
      if (ply && last - node.y < 17) continue
      last = node.y
      let from = ply - 1
      while (from > 0 && !isRoom(from)) from--
      labels.push({ node, isHere, ply, text: ply ? sans.slice(Math.max(0, from), ply).join(' \u00b7 ') : 'Town' })
    }
    const town = labels.at(-1)
    for (const { node, isHere, ply, text } of labels) {
      if (ply && !isHere && node.y - town.node.y < 17) continue
      const side = (Math.sign(node.x - town.node.x) || -1) * (isHere ? -1 : 1)
      const color = !ply ? '#d5e4ff' : isHere ? (isDanger ? '#ff9a86' : '#ffe2ac') : isDanger ? '#a08a80' : '#f6ead0'
      this.#write(text, node.x + side * (isHere ? 26 : 13), node.y, isHere ? 16 : 13.5, color, side > 0 ? 'left' : 'right')
    }
    for (const { part, level, kind, uci, key, x, y } of this.nodes.values()) {
      if (part !== 'fan' || level !== 1) continue
      if (kind !== 'dark') this.#write(this.ways.after(this.nodes.get(line.join(' ')).key, uci).san, x, y, 18, '#fff')
      else if (isAsking) this.#write('?', x, y, 17, '#d6c49f')
    }
  }
}
