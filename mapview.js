import { boxIn, lineTo, widen } from './atlas.js'
import { frame, inside as within, sideways } from './camera.js'
import { newlyCleared } from './dungeon.js'
import { headFor, stay } from './journey.js'
import { placeLabels } from './labels.js'
import { levelInfo } from './levels.js'
import { stepTowards } from './step.js'

const TRAVEL_MS = 1100
const FADE_MS = 350
// The most that the map moves on in one frame, so that it does not leap after a slow one.
const LONGEST_FRAME_MS = 50
const KINDLE_MS = 2200
// The time per frame for working out parts of the atlas that were never in view.
const SURVEY_MS = 5
// The sizes in pixels from which wings are drawn, are rough-hewn, and are looked into.
// Each of these comes in gradually, up to twice the size.
const TINY = 2.5
const ROUGH = 9
const DETAILED = 13
// How much larger than the clear part of the panel a wing is when it is all around the trainee.
const SURROUNDING = 0.3
const FONT = 'Palatino, Georgia, serif'

// How much of the panel the whole dungeon and a wing take up. The whole dungeon runs out
// of view into the fog.
const SHARES = { whole: 1.3, wing: 0.95 }

const clamp = t => Math.min(1, Math.max(0, t))
const smallest = box => Math.min(box.width, box.height)
const emergence = (box, size) => clamp(smallest(box) / size - 1)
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
  #labelled = 0
  #hasArrived = false
  #clock = 0
  #lastFrame = null
  // The rooms that were won or lost last, by whether they are lit.
  #changed = { lit: new Set(), dark: new Set(), since: -Infinity }
  #frame = null

  constructor(element, atlas, book) {
    Object.assign(this, { element, atlas, book })
    this.deep = element.querySelector('.deep').getContext('2d')
    this.seen = element.querySelector('.seen').getContext('2d')
  }

  // Shows a dungeon's plan, and the place that a line of moves has led to.
  // - `levelOf` maps a room's position to its level. It is only asked again for a new plan.
  // - `isExplored` and `isCleared` tell that about a wing.
  // - `grave` is the line to a place to be marked, or null.
  // - `focus` is the element whose place on the page is clear, and `namesIn` the one
  //   where names may lie.
  // - `share` is how much of that place the whole dungeon takes up.
  show(plan, line, { levelOf, isExplored, isCleared, focus, namesIn = focus, share = SHARES.whole, grave = null }) {
    const { width, height, left, top } = this.element.getBoundingClientRect()
    const resized = this.panel?.width !== width || this.panel?.height !== height
    if (resized) this.#resize(width, height)
    const placeOf = part => {
      const { x, y, width, height } = part.getBoundingClientRect()
      return { x: x - left, y: y - top, width, height }
    }
    Object.assign(this, { focus: placeOf(focus), names: placeOf(namesIn) })
    if (this.plan !== plan) {
      const sameDungeon = this.plan?.answers === plan.answers
      const keysOf = rooms => new Set(rooms.map(room => room.key))
      const lit = keysOf(sameDungeon ? newlyCleared(this.plan, plan) : [])
      const dark = keysOf(sameDungeon ? newlyCleared(plan, this.plan) : [])
      if (lit.size || dark.size) this.#changed = { lit, dark, since: this.#clock }
      if (!sameDungeon) this.#view = null
      Object.assign(this, { plan, levelOf })
    }
    Object.assign(this, { isExplored, isCleared, here: this.atlas.find(line), grave: grave && this.atlas.find(grave) })
    this.#highlight = null
    this.#travel(resized, share)
    this.#request()
  }

  // The step towards a place on the page, as in step.js.
  stepAt(clientX, clientY) {
    if (!this.#journey || this.#clock < this.#journey.until) return null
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

  #travel(resized, share) {
    const wing = this.here
    const box = frame(wing.shape, this.focus, wing.parent ? SHARES.wing : share)
    box.x += sideways(boxIn({ wing, box }, this.atlas.root), this.panel)
    const target = { wing, box }
    if (sameView(this.#journey?.target, target) && this.#view && !resized) return
    const still = !this.#view || resized || matchMedia('(prefers-reduced-motion: reduce)').matches
    this.#journey = still ? stay(target) : headFor(this.#journey, target, this.#clock, TRAVEL_MS)
    this.#hasArrived = false
  }

  #request() {
    this.#frame ??= requestAnimationFrame(now => {
      this.#frame = null
      const passed = Math.min(LONGEST_FRAME_MS, now - (this.#lastFrame ?? now))
      this.#lastFrame = now
      this.#clock += passed
      this.#draw(passed)
      if (!this.#frame) this.#lastFrame = null
    })
  }

  #draw(passed) {
    this.#view = this.#journey.at(this.#clock)
    if (this.#hasArrived) this.#labelled = clamp(this.#labelled + passed / FADE_MS)
    else this.#labelled = clamp(this.#labelled - 2 * passed / FADE_MS)
    if (!this.#hasArrived && !this.#labelled && this.#clock >= this.#journey.until) {
      this.#hasArrived = true
      this.#labels = placeLabels({
        ...this, focus: this.names, view: this.#view,
        measure: (text, size) => { this.seen.font = `${size}px ${FONT}`; return this.seen.measureText(text).width },
      })
    }
    for (const context of [this.deep, this.seen]) context.clearRect(0, 0, this.panel.width, this.panel.height)
    this.surveyUntil = performance.now() + SURVEY_MS
    this.unfinished = false
    this.known = new Set()
    this.fallen = []
    const top = widen(this.#view, this.panel)
    this.#drawWing(top.wing, top.box, this.#planOf(top.wing))
    if (this.here.parent) this.#drawFrame(this.here, 'rgb(236 229 216 / 0.9)')
    if (this.#highlight) this.#drawFrame(this.#highlight, '#ffcf70')
    this.#drawLabels()
    for (const box of this.fallen) this.#drawFallen(box)
    if (this.grave) this.#drawGrave()
    const isMoving = !this.#hasArrived || this.#labelled < 1
    if (isMoving || this.unfinished || this.#clock - this.#changed.since < KINDLE_MS) this.#request()
  }

  // The part of the plan for a wing. The wing of uncharted moves shares its parent's.
  #planOf(wing) { return lineTo(wing).reduce((plan, uci) => plan?.rooms.find(r => r.uci === uci), this.plan) ?? null }

  #isHidden({ x, y, width, height }) {
    return Math.min(width, height) < TINY || x > this.panel.width || y > this.panel.height || x + width < 0 || y + height < 0
  }

  // Draws a wing and what is in it. `plan` is its part of the level, if it has any.
  #drawWing(wing, box, plan) {
    if (this.#isHidden(box)) return
    if (!plan) return this.#drawUnplanned(wing, box, false)
    if (!wing.uncharted) {
      if (plan.state !== 'dark') this.known.add(wing)
      if (plan.fallen) this.fallen.push(box)
      if (!plan.rooms.length) {
        this.#drawRoom(wing, box, plan)
        return this.#drawParts(wing, box, plan.state !== 'dark')
      }
      if (plan.state === 'cleared' && wing.parent) this.#drawFloor(wing, box, plan)
    }
    const isOffBook = room => !wing.wings.some(w => w.uci === room.uci)
    for (const next of this.#look(wing) ?? []) {
      const beyond = next.uncharted ? plan.rooms.some(isOffBook) && plan : plan.rooms.find(r => r.uci === next.uci)
      this.#drawWing(next, within(box, next.place), beyond || null)
    }
  }

  // Opens a wing if there is time for it in this frame.
  #look(wing) {
    if (wing.wings || performance.now() < this.surveyUntil) return this.atlas.open(wing)
    this.unfinished = true
    return null
  }

  // Draws a wing that is not part of the level. `isLit` tells whether a room around it is,
  // and `alpha` how far what is around it has given way to its parts.
  #drawUnplanned(wing, box, isLit, alpha = 1) {
    if (this.#isHidden(box)) return
    const isExplored = wing.uci && this.isExplored(wing)
    if (isLit) {
      this.#drawWalls(wing, box, isExplored, alpha)
      if (!isExplored) return
    } else if (isExplored) this.#drawTrodden(wing, box, alpha)
    else if (wing.uncharted) return this.#drawUndiscovered(wing, box, alpha)
    else this.#drawUndiscovered(wing, box, alpha * (1 - emergence(box, DETAILED)))
    this.#drawParts(wing, box, isLit, alpha)
  }

  // Draws what is in a wing. Moves that the book leaves out only show where the trainee has been.
  #drawParts(wing, box, isLit, alpha = 1) {
    const share = alpha * emergence(box, DETAILED)
    if (!share) return
    const parts = this.#look(wing)?.filter(next => !wing.uncharted || this.isExplored(next)) ?? []
    for (const next of parts) this.#drawUnplanned(next, within(box, next.place), isLit, share)
  }

  // Marks where the trainee has been. The mark fades from the ground that they are further inside of.
  #drawTrodden(wing, box, alpha) {
    const excess = Math.max(box.width / this.focus.width, box.height / this.focus.height) - 1
    this.seen.fillStyle = this.isCleared(wing) ? `hsl(${this.#hueOf(wing.key)} 58% 54% / 0.4)` : 'rgb(214 200 170 / 0.13)'
    this.#fill(this.seen, wing, box, alpha * (1 - clamp(excess / SURROUNDING)))
  }

  // Fills a wing with the current style. The smallest ones are faint.
  #fill(context, wing, box, alpha = 1) {
    context.globalAlpha = alpha * emergence(box, TINY)
    this.#outline(context, wing, box)
    context.fill()
    context.globalAlpha = 1
  }

  #hueOf(key) { return levelInfo(this.levelOf(key)).hue }

  // Lights the ground between the rooms of a cleared wing.
  #drawFloor(wing, box, { key }) {
    this.deep.fillStyle = `hsl(${this.#hueOf(key)} 58% 54% / 0.3)`
    this.#fill(this.deep, wing, box)
  }

  // The walls inside a room that the trainee has seen.
  #drawWalls(wing, box, isExplored, alpha) {
    const { seen } = this
    seen.fillStyle = `rgb(0 0 0 / ${isExplored ? 0 : 0.4})`
    this.#fill(seen, wing, box, alpha)
    this.#stroke(seen, 'rgb(0 0 0 / 0.28)', 0.8, box, alpha)
  }

  #drawUndiscovered(wing, box, alpha) {
    if (!alpha) return
    this.deep.fillStyle = `rgb(0 0 0 / ${0.25 + 0.3 * noiseOf(wing)()})`
    this.#fill(this.deep, wing, box, alpha)
    this.#stroke(this.deep, 'rgb(200 195 185 / 0.17)', 0.6, box, alpha)
  }

  // Lines the wing that was filled last.
  #stroke(context, style, width, box, alpha = 1) {
    context.globalAlpha = alpha * emergence(box, TINY)
    context.strokeStyle = style
    context.lineWidth = width
    context.stroke()
    context.globalAlpha = 1
  }

  #drawRoom(wing, box, { key, state }) {
    const hue = this.#hueOf(key)
    if (state === 'dark') {
      this.deep.fillStyle = 'rgb(0 0 0 / 0.6)'
      this.#fill(this.deep, wing, box)
      return this.#stroke(this.deep, `hsl(${hue} 45% 62% / 0.75)`, 1, box)
    }
    const { seen } = this
    const progress = clamp((this.#clock - this.#changed.since) / KINDLE_MS)
    const heat = this.#changed.lit.has(key) ? progress : 1
    const ember = this.#changed.dark.has(key) ? 1 - progress : 0
    const lit = state === 'cleared'
    const flash = heat < 1 ? Math.sin(Math.PI * heat) : 0.8 * ember
    const light = (lit ? 54 : 22) * Math.min(1, heat * 2) + 40 * flash
    seen.save()
    seen.shadowColor = lit ? `hsl(35 95% 60% / ${0.7 * heat})` : 'rgb(0 0 0 / 0.9)'
    seen.shadowBlur = Math.min(10, 2 + smallest(box) / 5) * (window.devicePixelRatio || 1)
    seen.fillStyle = `hsl(${hue} ${lit ? 58 : 20 + 38 * ember}% ${light}%)`
    this.#fill(seen, wing, box)
    seen.restore()
  }

  // Traces a rough-hewn room: a box with its corners cut unevenly.
  #outline(context, wing, { x, y, width, height }) {
    context.beginPath()
    const roughness = emergence({ width, height }, ROUGH)
    if (!roughness) return context.rect(x, y, width, height)
    const noise = noiseOf(wing)
    const cut = () => Math.min(14, roughness * Math.min(width, height) * (0.08 + 0.14 * noise()))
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

  // Marks the place where rooms can be won back, or the way to it from the edge of the panel.
  #drawGrave() {
    const { seen, panel } = this
    const box = boxIn(this.#view, this.grave)
    const keep = (value, low, high) => Math.min(high, Math.max(low, value))
    const x = keep(box.x + box.width / 2, 14, panel.width - 14)
    const y = keep(box.y + box.height / 2, Math.min(this.focus.y + 14, panel.height - 14), panel.height - 26)
    seen.save()
    Object.assign(seen, { fillStyle: '#ffd98a', strokeStyle: '#2a1c05', lineWidth: 3, lineJoin: 'round', textAlign: 'center', textBaseline: 'middle' })
    seen.font = '22px sans-serif'
    seen.shadowColor = '#ffb84d'
    seen.shadowBlur = 12 * (window.devicePixelRatio || 1)
    seen.strokeText('\u265A\uFE0E', x, y)
    seen.fillText('\u265A\uFE0E', x, y)
    seen.restore()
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

  #drawLabels() {
    const { seen } = this
    seen.save()
    Object.assign(seen, { textAlign: 'center', textBaseline: 'middle', lineJoin: 'round', lineWidth: 3 })
    for (const { wing, rows, size, anchor } of this.#labels) {
      const { x, y: middle } = within(boxIn(this.#view, wing), anchor)
      seen.globalAlpha = this.#labelled * (this.known.has(wing) ? 1 : 0.6)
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
