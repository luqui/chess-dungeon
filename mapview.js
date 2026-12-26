import { around, boxIn, lineTo, widen } from './atlas.js'
import { between, frame, inside as within, sideways } from './camera.js'
import { newlyCleared } from './dungeon.js'
import { fogImage } from './fog.js'
import { placeLabels } from './labels.js'
import { levelInfo } from './levels.js'
import { stepTowards } from './step.js'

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
const sides = ['x', 'y', 'width', 'height']
const sameView = (a, b) => a?.wing === b.wing && sides.every(side => Math.abs(a.box[side] - b.box[side]) < 1e-6)

// Numbers from 0 to 1 that depend only on a wing's place, so that it keeps its looks.
function noiseOf({ place }) {
  let h = place ? 1 + Math.floor(((place.x * 7919.17 + place.y * 104729.3) % 1) * 2147483645) : 7919
  return () => (h = (h * 48271) % 2147483647) / 2147483647
}

// Shows the atlas on two canvases with fog between them: the undiscovered part
// below it, and the rooms that the trainee has seen above.
export class MapView {
  #view = null
  #journey = null
  #highlight = null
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
  // - `isExplored` and `isCleared` tell that about a wing.
  // - `focus` is the element whose place on the page is clear.
  show(plan, line, { levelOf, isExplored, isCleared, focus }) {
    const { width, height, left, top } = this.element.getBoundingClientRect()
    const clear = focus.getBoundingClientRect()
    const resized = this.panel?.width !== width || this.panel?.height !== height
    if (resized) this.#resize(width, height)
    this.focus = { x: clear.left - left, y: clear.top - top, width: clear.width, height: clear.height }
    if (this.plan !== plan) {
      const sameDungeon = this.plan?.answers === plan.answers
      const rooms = new Set(sameDungeon ? newlyCleared(this.plan, plan) : [])
      if (rooms.size) this.#kindled = { rooms, since: performance.now() }
      if (!sameDungeon) this.#view = null
      Object.assign(this, { plan, levelOf })
    }
    Object.assign(this, { isExplored, isCleared, here: this.atlas.find(line) })
    this.path = new Set(around(this.here).slice(1))
    this.#highlight = null
    this.#travel(resized)
    this.#request()
  }

  // The step towards a place on the page, as in step.js.
  stepAt(clientX, clientY) {
    if (!this.#journey?.arrived) return null
    const { left, top } = this.element.getBoundingClientRect()
    return stepTowards(this.atlas, this.#journey.target, { x: clientX - left, y: clientY - top }, this.isExplored)
  }

  // Marks the room that a step leads to.
  highlight(step) {
    this.#highlight = step?.wing ?? null
    if (this.#journey) this.#request()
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

  #travel(resized) {
    const wing = this.here
    const box = frame(wing.shape, this.focus, wing.parent ? SHARES.wing : SHARES.whole)
    box.x += sideways(boxIn({ wing, box }, this.atlas.root), this.panel)
    const target = { wing, box }
    if (sameView(this.#journey?.target, target) && this.#view) return
    const still = !this.#view || resized || matchMedia('(prefers-reduced-motion: reduce)').matches
    const from = still ? target : this.#view
    const known = new Set(around(from.wing))
    const shared = around(wing).find(w => known.has(w))
    this.#journey = {
      target, shared, from: boxIn(from, shared), to: boxIn(target, shared),
      since: performance.now() - (still ? TRAVEL_MS : 0), arrived: false,
    }
  }

  #request() { this.#frame ??= requestAnimationFrame(now => { this.#frame = null; this.#draw(now) }) }

  #draw(now) {
    const journey = this.#journey
    const progress = clamp((now - journey.since) / TRAVEL_MS)
    const { target, shared, from, to } = journey
    this.#view = progress === 1 ? target : { wing: shared, box: between(from, to, ease(progress)) }
    if (progress === 1 && !journey.arrived) {
      journey.arrived = true
      this.#labels = placeLabels({
        ...this, view: target,
        measure: (text, size) => { this.seen.font = `${size}px ${FONT}`; return this.seen.measureText(text).width },
      })
    }
    for (const context of [this.deep, this.seen]) context.clearRect(0, 0, this.panel.width, this.panel.height)
    this.surveyUntil = performance.now() + SURVEY_MS
    this.unfinished = false
    this.known = new Set()
    this.fallen = []
    this.now = now
    const top = widen(this.#view, this.panel)
    this.#drawWing(top.wing, top.box, this.#planOf(top.wing), around(top.wing).includes(this.here))
    if (this.here.parent) this.#drawFrame(this.here, 'rgb(236 229 216 / 0.9)')
    if (this.#highlight) this.#drawFrame(this.#highlight, '#ffcf70')
    const sinceArrival = now - journey.since - TRAVEL_MS
    this.#drawLabels(progress < 1 ? 1 - clamp((now - journey.since) / (FADE_MS / 2)) : clamp(sinceArrival / FADE_MS))
    for (const box of this.fallen) this.#drawFallen(box)
    if (sinceArrival < FADE_MS || this.unfinished || now - this.#kindled.since < KINDLE_MS) this.#request()
  }

  // The part of the plan for a wing. The wing of uncharted moves shares its parent's.
  #planOf(wing) { return lineTo(wing).reduce((plan, uci) => plan?.rooms.find(r => r.uci === uci), this.plan) ?? null }

  #isHidden({ x, y, width, height }) {
    return Math.min(width, height) < TINY || x > this.panel.width || y > this.panel.height || x + width < 0 || y + height < 0
  }

  // Draws a wing and what is in it. `plan` is its part of the level, if it has any, and
  // `isInside` tells whether the trainee is somewhere around it.
  #drawWing(wing, box, plan, isInside) {
    if (this.#isHidden(box)) return
    isInside ||= wing === this.here
    if (!plan) return this.#drawUnplanned(wing, box, false)
    if (!wing.uncharted) {
      if (plan.state !== 'dark') this.known.add(wing)
      if (plan.fallen) this.fallen.push(box)
      if (!plan.rooms.length) {
        this.#drawRoom(wing, box, plan, isInside)
        return this.#drawParts(wing, box, plan.state !== 'dark')
      }
      if (plan.state === 'cleared' && wing.parent) this.#drawFloor(wing, box, plan)
    }
    const isOffBook = room => !wing.wings.some(w => w.uci === room.uci)
    for (const next of this.#look(wing) ?? []) {
      const beyond = next.uncharted ? plan.rooms.some(isOffBook) && plan : plan.rooms.find(r => r.uci === next.uci)
      this.#drawWing(next, within(box, next.place), beyond || null, isInside)
    }
  }

  // Opens a wing if there is time for it in this frame.
  #look(wing) {
    if (wing.wings || performance.now() < this.surveyUntil) return this.atlas.open(wing)
    this.unfinished = true
    return null
  }

  // Draws a wing that is not part of the level. `isLit` tells whether a room around it is.
  #drawUnplanned(wing, box, isLit) {
    if (this.#isHidden(box)) return
    const isExplored = wing.uci && this.isExplored(wing)
    if (isLit) {
      this.#drawWalls(wing, box, isExplored)
      if (!isExplored) return
    } else if (isExplored) this.#drawTrodden(wing, box)
    else if (wing.uncharted || smallest(box) < DETAILED) return this.#drawUndiscovered(wing, box)
    if (smallest(box) >= DETAILED) this.#drawParts(wing, box, isLit)
  }

  // Draws what is in a wing. Moves that the book leaves out only show where the trainee has been.
  #drawParts(wing, box, isLit) {
    if (smallest(box) < DETAILED) return
    const parts = this.#look(wing)?.filter(next => !wing.uncharted || this.isExplored(next)) ?? []
    for (const next of parts) this.#drawUnplanned(next, within(box, next.place), isLit)
  }

  // Marks where the trainee has been, but not the ground that they are further inside of.
  #drawTrodden(wing, box) {
    if (this.path.has(wing)) return
    this.#outline(this.seen, wing, box)
    this.seen.fillStyle = this.isCleared(wing) ? `hsl(${this.#hueOf(wing.key)} 58% 54% / 0.4)` : 'rgb(214 200 170 / 0.13)'
    this.seen.fill()
  }

  #hueOf(key) { return levelInfo(this.levelOf(key)).hue }

  // Lights the ground between the rooms of a cleared wing.
  #drawFloor(wing, box, { key }) {
    this.#outline(this.deep, wing, box)
    this.deep.fillStyle = `hsl(${this.#hueOf(key)} 58% 54% / 0.3)`
    this.deep.fill()
  }

  // The walls inside a room that the trainee has seen.
  #drawWalls(wing, box, isExplored) {
    this.#outline(this.seen, wing, box)
    this.seen.strokeStyle = 'rgb(0 0 0 / 0.28)'
    this.seen.lineWidth = 0.8
    this.seen.stroke()
    this.seen.fillStyle = 'rgb(0 0 0 / 0.4)'
    if (!isExplored) this.seen.fill()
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

  #drawRoom(wing, box, { key, state }, isInside) {
    const hue = this.#hueOf(key)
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
    seen.globalAlpha = isInside ? 1 : 0.6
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

  #drawFrame(wing, color) {
    const { x, y, width, height } = boxIn(this.#view, wing)
    this.seen.strokeStyle = color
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
      const { x, y: middle } = within(boxIn(this.#view, wing), anchor)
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
