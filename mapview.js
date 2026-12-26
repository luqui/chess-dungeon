import { boxIn, widen } from './atlas.js'
import { frame, inside as within, sideways } from './camera.js'
import { newlyCleared } from './dungeon.js'
import { Survey, drawGlow } from './ground.js'
import { headFor, sights, stay } from './journey.js'
import { placeLabels } from './labels.js'
import { Plates } from './plates.js'
import { stepTowards } from './step.js'

const TRAVEL_MS = 1100
const FADE_MS = 350
// The most that the map moves on in one frame, so that it does not leap after a slow one.
const LONGEST_FRAME_MS = 50
const KINDLE_MS = 2200
const BLEND_MS = 250
// The most shapes to draw in a frame.
const BATCH = 300
// How much a picture is enlarged or shrunk before another one takes over.
const ZOOM_STEP = 4
const FONT = 'Palatino, Georgia, serif'

// How much of the panel the whole dungeon and a wing take up. The whole dungeon runs out
// of view into the fog.
const SHARES = { whole: 1.3, wing: 0.95 }

const clamp = t => Math.min(1, Math.max(0, t))
const sides = ['x', 'y', 'width', 'height']
const sameView = (a, b) => a?.wing === b.wing && sides.every(side => Math.abs(a.box[side] - b.box[side]) < 1e-6)

// Shows the atlas on two canvases with fog between them: the undiscovered part
// below it, and the rooms that the trainee has seen above. It draws pictures of a few
// views, a part in every frame, and shows the views between them from those.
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
  // The views to draw pictures of. The first one may have a survey, and a picture so far.
  #tasks = []
  // Whether the last picture may be out of date.
  #isStale = false
  // What it was last told to show.
  #shown = null

  constructor(element, atlas, book) {
    Object.assign(this, { element, atlas, book })
    this.deep = element.querySelector('.deep').getContext('2d')
    this.seen = element.querySelector('.seen').getContext('2d')
    this.plates = new Plates([this.deep, this.seen], BLEND_MS)
    new ResizeObserver(() => this.#refit()).observe(element)
  }

  // Shows a dungeon's plan, and the place that a line of moves has led to.
  // - `levelOf` maps a room's position to its level. It is only asked again for a new plan.
  // - `isExplored` and `isCleared` tell that about a wing.
  // - `grave` is the line to a place to be marked, or null.
  // - `focus` is the element whose place on the page is clear, and `namesIn` the one
  //   where names may lie.
  // - `share` is how much of that place the whole dungeon takes up.
  show(...shown) {
    this.#shown = shown
    this.#lookWhenCharted()
  }

  #lookWhenCharted() {
    const shown = this.#shown
    const [, line, { grave }] = shown
    const missing = [line, grave ?? []].find(moves => !this.atlas.find(moves))
    if (!missing) return this.#lookAt(...shown)
    this.atlas.chart(missing).then(() => shown === this.#shown && this.#lookWhenCharted())
  }

  #refit() {
    const { width, height } = this.element.getBoundingClientRect()
    const hasChanged = this.panel?.width !== width || this.panel?.height !== height
    if (this.#shown && hasChanged && width && height) this.#lookWhenCharted()
  }

  #lookAt(plan, line, { levelOf, isExplored, isCleared, focus, namesIn = focus, share = SHARES.whole, grave = null }) {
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
      // They show once the picture has them.
      if (lit.size || dark.size) this.#changed = { lit, dark, since: null }
      if (!sameDungeon) this.#view = null
      Object.assign(this, { plan, levelOf })
    }
    Object.assign(this, { isExplored, isCleared, here: this.atlas.find(line), grave: grave && this.atlas.find(grave) })
    this.#highlight = null
    this.#isStale = true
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
    this.sheet = { width: Math.round(width * density) / density, height: Math.round(height * density) / density }
    for (const context of [this.deep, this.seen]) {
      context.canvas.width = Math.round(width * density)
      context.canvas.height = Math.round(height * density)
      context.setTransform(density, 0, 0, density, 0, 0)
    }
  }

  #travel(resized, share) {
    const wing = this.here
    const box = frame(wing.shape, this.focus, wing.parent ? SHARES.wing : share)
    const around = widen({ wing, box }, this.panel)
    if (!around.wing.parent) box.x += sideways(around.box, this.panel)
    const target = { wing, box }
    if (sameView(this.#journey?.target, target) && this.#view && !resized) return
    const isCut = !this.#view || resized || matchMedia('(prefers-reduced-motion: reduce)').matches
    this.#journey = isCut ? stay(target) : headFor(this.#journey, target, this.#clock, TRAVEL_MS)
    const still = this.#clock >= this.#journey.until
    this.#hasArrived = false
    if (still) this.plates.clear()
    this.#tasks = still ? [] : sights(this.#journey, this.#clock, this.panel, ZOOM_STEP).map(view => ({ view }))
    this.#isStale = still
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
    const isAtRest = this.#clock >= this.#journey.until && !this.#tasks.length
    if (isAtRest && this.#isStale) {
      this.#tasks = [{ view: this.#journey.target }]
      this.#isStale = false
    } else if (isAtRest && this.plates.isSettled(this.#clock)) this.plates.keepLast()
    if (this.#tasks.length) this.#paint()
    for (const context of [this.deep, this.seen]) context.clearRect(0, 0, this.panel.width, this.panel.height)
    this.plates.show(this.#view, this.#clock, this.sheet)
    const progress = clamp((this.#clock - (this.#changed.since ?? this.#clock)) / KINDLE_MS)
    if (progress < 1 && this.#changed.since !== null) this.#drawChange(progress)
    if (this.here.parent) this.#drawFrame(this.here, 'rgb(236 229 216 / 0.9)')
    if (this.#highlight) this.#drawFrame(this.#highlight, '#ffcf70')
    this.#drawLabels()
    if (this.grave) this.#drawGrave()
    const isMoving = !this.#hasArrived || this.#labelled < 1
    const isDrawing = this.#tasks.length || this.#isStale || !this.plates.isSettled(this.#clock)
    if (isMoving || isDrawing || progress < 1) this.#request()
  }

  // Draws a part of the next picture. When there is nothing to show yet, it draws all it can at once.
  #paint() {
    const [task] = this.#tasks
    const isFirst = this.plates.isEmpty
    task.survey ??= new Survey(task.view, this)
    const { survey } = task
    if (!survey.isFinished && !isFirst) return delete task.survey
    task.picture ??= this.#blank()
    const [deep, seen] = task.picture
    for (const { layer, draw } of survey.shapes.splice(0, isFirst ? Infinity : BATCH)) draw({ deep, seen }[layer])
    if (survey.shapes.length) return
    this.#tasks.shift()
    this.plates.add(task.view, task.picture, this.#clock)
    if (!survey.isFinished) this.#isStale = true
    if (survey.isWaiting) {
      this.atlas.settle().then(() => {
        this.#isStale = true
        this.#request()
      })
    }
    if (this.#tasks.length) return
    Object.assign(this, { known: survey.known, rooms: survey.rooms })
    if (!this.#isStale) this.#changed.since ??= this.#clock
  }

  #blank() {
    const picture = this.plates.blank()
    const density = window.devicePixelRatio || 1
    for (const context of picture) {
      context.setTransform(density, 0, 0, density, 0, 0)
      context.clearRect(0, 0, this.panel.width, this.panel.height)
    }
    return picture
  }

  // Lets the rooms that were won flare up, and those that were lost die down.
  #drawChange(progress) {
    const glow = { lit: 0.8 * Math.sin(Math.PI * progress), dark: 0.8 * (1 - progress) }
    for (const [change, alpha] of Object.entries(glow)) {
      for (const key of this.#changed[change]) {
        const room = this.rooms.get(key)
        if (room) drawGlow(this.seen, room.wing, boxIn(this.#view, room.wing), room.hue, alpha)
      }
    }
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
