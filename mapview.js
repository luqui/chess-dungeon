import { between, frame, project, withinSides } from './camera.js'
import { newlyCleared } from './dungeon.js'
import { fogImage } from './fog.js'
import { placeLabels } from './labels.js'
import { levelInfo } from './levels.js'

const TRAVEL_MS = 1100
const FADE_MS = 350
const KINDLE_MS = 2200
// The time per frame for working out parts of the atlas that were never in view.
const SURVEY_MS = 5
// The smallest wings, in pixels, that are drawn and that are looked into.
const TINY = 2.5
const DETAILED = 13
const FONT = 'Palatino, Georgia, serif'

// How much of the panel the whole dungeon and a wing take up. The whole dungeon runs out
// of view into the fog.
const SHARES = { whole: 1.3, wing: 0.95 }

const ease = t => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2)
const clamp = t => Math.min(1, Math.max(0, t))
const smallest = box => Math.min(box.width, box.height)
const same = (a, b) => a && ['x', 'y', 'width', 'height'].every(side => Math.abs(a[side] - b[side]) < 1e-9)

// Numbers from 0 to 1 that depend only on a wing's place, so that it keeps its looks.
function noiseOf({ box: { x, y } }) {
  let h = 1 + Math.floor(((x * 7919.17 + y * 104729.3) % 1) * 2147483645)
  return () => (h = (h * 48271) % 2147483647) / 2147483647
}

// Shows the atlas on two canvases with fog between them: the undiscovered part
// below it, and the rooms that the trainee has seen above.
export class MapView {
  #camera = null
  #journey = null
  #labels = []
  #kindled = { rooms: new Set(), since: -Infinity }
  #frame = null

  constructor(element, atlas, book) {
    Object.assign(this, { element, atlas, book })
    this.deep = element.querySelector('.deep').getContext('2d')
    this.seen = element.querySelector('.seen').getContext('2d')
    element.style.setProperty('--fog', fogImage())
  }

  // Shows a dungeon's plan, and the place that a line of moves has led to.
  // - `levelOf` maps a room's position to its level. It is only asked again for a new plan.
  // - `focus` is the element whose place on the page is clear.
  // - `over` tells whether the game has ended.
  show(plan, line, { levelOf, focus, over }) {
    const { width, height, left, top } = this.element.getBoundingClientRect()
    const clear = focus.getBoundingClientRect()
    const resized = this.panel?.width !== width || this.panel?.height !== height
    if (resized) this.#resize(width, height)
    this.focus = { x: clear.left - left, y: clear.top - top, width: clear.width, height: clear.height }
    if (this.plan !== plan) {
      const sameDungeon = this.plan?.answers === plan.answers
      const rooms = new Set(sameDungeon ? newlyCleared(this.plan, plan) : [])
      if (rooms.size) this.#kindled = { rooms, since: performance.now() }
      if (!sameDungeon) this.#camera = null
      Object.assign(this, { plan, levelOf })
    }
    this.#locate(line, over)
    this.#travel(resized)
    this.#request()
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

  // Follows a line to the last room it has on the map.
  #locate(line, over) {
    let wing = this.atlas.root
    let plan = this.plan
    let entered = 0
    for (const uci of line) {
      const isLast = plan && !plan.rooms.length && (over || (!plan.answers && plan.state !== 'dark'))
      const next = plan?.rooms.find(r => r.uci === uci)
      if (isLast || (!next && !this.book.theory(wing.key).some(m => m.uci === uci))) break
      wing = this.atlas.enter(wing, uci)
      plan = next
      entered++
    }
    this.here = { wing, line: line.slice(0, entered), share: entered ? SHARES.wing : SHARES.whole }
  }

  #travel(resized) {
    const to = withinSides(frame(this.here.wing.box, this.panel, this.focus, this.here.share), this.atlas.root.box)
    if (same(this.#journey?.to ?? this.#camera, to)) return
    const still = !this.#camera || resized || matchMedia('(prefers-reduced-motion: reduce)').matches
    this.#journey = { from: still ? to : this.#camera, to, since: performance.now() - (still ? TRAVEL_MS : 0), arrived: false }
  }

  #request() { this.#frame ??= requestAnimationFrame(now => { this.#frame = null; this.#draw(now) }) }

  #draw(now) {
    const journey = this.#journey
    const progress = clamp((now - journey.since) / TRAVEL_MS)
    this.#camera = between(journey.from, journey.to, ease(progress))
    if (progress === 1 && !journey.arrived) {
      journey.arrived = true
      this.#labels = placeLabels({
        ...this, camera: this.#camera, line: this.here.line,
        measure: (text, size) => { this.seen.font = `${size}px ${FONT}`; return this.seen.measureText(text).width },
      })
    }
    for (const context of [this.deep, this.seen]) context.clearRect(0, 0, this.panel.width, this.panel.height)
    this.surveyUntil = performance.now() + SURVEY_MS
    this.unfinished = false
    this.known = new Set()
    this.fallen = []
    this.now = now
    this.#drawWing(this.atlas.root, this.plan, this.here.line.length === 0)
    this.#drawHere()
    const sinceArrival = now - journey.since - TRAVEL_MS
    this.#drawLabels(progress < 1 ? 1 - clamp((now - journey.since) / (FADE_MS / 2)) : clamp(sinceArrival / FADE_MS))
    for (const box of this.fallen) this.#drawFallen(box)
    if (sinceArrival < FADE_MS || this.unfinished || now - this.#kindled.since < KINDLE_MS) this.#request()
  }

  // Draws a wing and what is in it. `plan` is its part of the level, if it has any, and
  // `inside` tells whether the trainee is somewhere around it.
  #drawWing(wing, plan, inside) {
    const box = project(wing.box, this.#camera, this.panel)
    const { width, height } = this.panel
    if (smallest(box) < TINY || box.x > width || box.y > height || box.x + box.width < 0 || box.y + box.height < 0) return
    inside ||= wing === this.here.wing
    if (plan && !wing.uncharted) {
      if (plan.state !== 'dark') this.known.add(wing)
      if (plan.fallen) this.fallen.push(box)
      if (!plan.rooms.length) {
        this.#drawRoom(wing, box, plan, inside)
        return this.#drawInterior(wing, box, plan.state === 'dark' ? this.#drawUndiscovered : this.#drawWalls)
      }
    }
    if (!plan) return this.#drawInterior(wing, box, this.#drawUndiscovered, this.#drawUndiscovered)
    for (const next of this.#look(wing) ?? []) {
      const beyond = next.uncharted
        ? plan.rooms.some(r => !wing.wings.some(w => w.uci === r.uci)) && plan
        : plan.rooms.find(r => r.uci === next.uci)
      this.#drawWing(next, beyond || null, inside)
    }
  }

  // Opens a wing if there is time for it in this frame.
  #look(wing) {
    if (wing.wings || performance.now() < this.surveyUntil) return this.atlas.open(wing)
    this.unfinished = true
    return null
  }

  // Draws the parts of a wing that no level has reached yet, down to those too small to
  // look into. `whole` draws the wing itself where it is not divided further.
  #drawInterior(wing, box, draw, whole = () => {}) {
    const { width, height } = this.panel
    if (smallest(box) < TINY || box.x > width || box.y > height || box.x + box.width < 0 || box.y + box.height < 0) return
    const wings = wing.uncharted || smallest(box) < DETAILED ? null : this.#look(wing)
    if (!wings) return whole.call(this, wing, box)
    for (const next of wings) this.#drawInterior(next, project(next.box, this.#camera, this.panel), draw, draw)
  }

  // The walls inside a room that the trainee has seen.
  #drawWalls(wing, box) {
    this.#outline(this.seen, wing, box)
    this.seen.strokeStyle = 'rgb(0 0 0 / 0.28)'
    this.seen.lineWidth = 0.8
    this.seen.stroke()
  }

  #drawUndiscovered(wing, box) {
    const shade = noiseOf(wing)()
    const { deep } = this
    this.#outline(deep, wing, box)
    deep.fillStyle = `rgb(0 0 0 / ${0.25 + 0.3 * shade})`
    deep.fill()
    deep.strokeStyle = 'rgb(200 195 185 / 0.17)'
    deep.lineWidth = 0.6
    deep.stroke()
  }

  #drawRoom(wing, box, { key, state }, inside) {
    const hue = levelInfo(this.levelOf(key)).hue
    const room = [...this.#kindled.rooms].find(r => r.key === key)
    const heat = room ? clamp((this.now - this.#kindled.since) / KINDLE_MS) : 1
    if (state === 'dark') {
      const { deep } = this
      this.#outline(deep, wing, box)
      deep.fillStyle = 'rgb(0 0 0 / 0.6)'
      deep.fill()
      deep.strokeStyle = `hsl(${hue} 45% 62% / 0.75)`
      deep.lineWidth = 1
      deep.stroke()
      return
    }
    const { seen } = this
    const lit = state === 'cleared'
    seen.save()
    seen.globalAlpha = inside ? 1 : 0.6
    seen.shadowColor = lit ? `hsl(35 95% 60% / ${0.7 * heat})` : 'rgb(0 0 0 / 0.9)'
    seen.shadowBlur = Math.min(10, 2 + smallest(box) / 5) * (window.devicePixelRatio || 1)
    this.#outline(seen, wing, box)
    const flash = heat < 1 ? Math.sin(Math.PI * heat) : 0
    const light = (lit ? 54 : 22) * Math.min(1, heat * 2) + 40 * flash
    seen.fillStyle = `hsl(${hue} ${lit ? 58 : 20}% ${light}%)`
    seen.fill()
    seen.restore()
  }

  // Traces a rough-hewn room: a box with its corners cut unevenly.
  #outline(context, wing, { x, y, width, height }) {
    context.beginPath()
    if (Math.min(width, height) < 9) return context.rect(x, y, width, height)
    const noise = noiseOf(wing)
    const cut = () => Math.min(14, Math.min(width, height) * (0.08 + 0.14 * noise()))
    const [right, bottom] = [x + width, y + height]
    const corners = [
      [x + cut(), y], [right - cut(), y], [right, y + cut()], [right, bottom - cut()],
      [right - cut(), bottom], [x + cut(), bottom], [x, bottom - cut()], [x, y + cut()],
    ]
    corners.forEach(([px, py], i) => (i ? context.lineTo(px, py) : context.moveTo(px, py)))
    context.closePath()
  }

  #drawHere() {
    if (!this.here.line.length) return
    const { x, y, width, height } = project(this.here.wing.box, this.#camera, this.panel)
    this.seen.strokeStyle = 'rgb(236 229 216 / 0.9)'
    this.seen.lineWidth = 1.6
    this.seen.beginPath()
    this.seen.roundRect(x - 2, y - 2, width + 4, height + 4, 5)
    this.seen.stroke()
  }

  #drawFallen(box) {
    const { seen } = this
    const [x, y, size] = [box.x + box.width / 2, box.y + box.height / 2, Math.min(24, 0.8 * smallest(box))]
    seen.fillStyle = '#ff6b57'
    seen.strokeStyle = '#000'
    seen.lineWidth = 2
    seen.beginPath()
    if (size < 8) {
      seen.arc(x, y, 2, 0, 2 * Math.PI)
      seen.stroke()
      seen.fill()
      return
    }
    Object.assign(seen, { font: `${size}px sans-serif`, textAlign: 'center', textBaseline: 'middle' })
    seen.strokeText('\u265A\uFE0E', x, y)
    seen.fillText('\u265A\uFE0E', x, y)
  }

  #drawLabels(alpha) {
    const { seen } = this
    seen.save()
    Object.assign(seen, { textAlign: 'center', textBaseline: 'middle', lineJoin: 'round', lineWidth: 3 })
    for (const { wing, rows, size, anchor } of this.#labels) {
      const { x, y: middle } = project({ ...anchor, width: 0, height: 0 }, this.#camera, this.panel)
      seen.globalAlpha = alpha * (this.known.has(wing) ? 1 : 0.6)
      seen.font = `${size}px ${FONT}`
      seen.strokeStyle = 'rgb(0 0 0 / 0.75)'
      seen.fillStyle = '#f4ecdc'
      rows.forEach((row, i) => {
        const y = middle + (i - (rows.length - 1) / 2) * size * 1.12
        seen.strokeText(row, x, y)
        seen.fillText(row, x, y)
      })
    }
    seen.restore()
  }
}
