import { around, boxIn, widen } from './atlas.js'
import { frame, inside as within, sideways } from './camera.js'
import { newlyCleared } from './dungeon.js'
import { Survey, drawGlow } from './ground.js'
import { headFor, sights, stay } from './journey.js'
import { placeLabels, placeMoves } from './labels.js'
import { drawHeap, drawLoot, lootOf } from './loot.js'
import { Plates } from './plates.js'
import { stepTowards } from './step.js'

const TRAVEL_MS = 1100
const FADE_MS = 350
// The most that the map moves on in one frame, so that it does not leap after a slow one.
const LONGEST_FRAME_MS = 50
const KINDLE_MS = 2200
const BLEND_MS = 250
// How long loot flies, and how long after one piece the next one follows.
const FLIGHT_MS = 800
const FOLLOW_MS = 110
const MOST_FLIGHTS = 12
const HEAP = 32
const LOOT = 34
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
  // Loot in the air, as { kind, wing, isDropped, since }. It starts once the map is at rest.
  #flights = []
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
  // - `isExplored`, `isCleared` and `hasLoot` tell that about a wing.
  // - `graves` are where loot was dropped, as { line, loot }. `loot` are its rooms.
  // - `carried` are the rooms whose loot the trainee has. What is new flies to the element
  //   `purse`, and flies from there when it is dropped.
  // - `focus` is the element whose place on the page is clear, and `namesIn` the one
  //   where names may lie.
  // - `share` is how much of that place the whole dungeon takes up.
  show(...shown) {
    this.#shown = shown
    this.#lookWhenCharted()
  }

  #lookWhenCharted() {
    const shown = this.#shown
    const [, line, { graves = [] }] = shown
    const missing = [line, ...graves.map(grave => grave.line)].find(moves => !this.atlas.find(moves))
    if (!missing) return this.#lookAt(...shown)
    this.atlas.chart(missing).then(() => shown === this.#shown && this.#lookWhenCharted())
  }

  #refit() {
    const { width, height } = this.element.getBoundingClientRect()
    const hasChanged = this.panel?.width !== width || this.panel?.height !== height
    if (this.#shown && hasChanged && width && height) this.#lookWhenCharted()
  }

  #lookAt(plan, line, { levelOf, isExplored, isCleared, hasLoot = () => true, focus, namesIn = focus, share = SHARES.whole, graves = [], carried = [], purse = null }) {
    const { width, height, left, top } = this.element.getBoundingClientRect()
    const resized = this.panel?.width !== width || this.panel?.height !== height
    if (resized) this.#resize(width, height)
    const placeOf = part => {
      const { x, y, width, height } = part.getBoundingClientRect()
      return { x: x - left, y: y - top, width, height }
    }
    Object.assign(this, { focus: placeOf(focus), names: placeOf(namesIn) })
    const sameDungeon = this.plan?.answers === plan.answers
    if (this.plan !== plan) {
      const keysOf = rooms => new Set(rooms.map(room => room.key))
      const lit = keysOf(sameDungeon ? newlyCleared(this.plan, plan) : [])
      const dark = keysOf(sameDungeon ? newlyCleared(plan, this.plan) : [])
      // They show once the picture has them.
      if (lit.size || dark.size) this.#changed = { lit, dark, since: null }
      if (!sameDungeon) this.#view = null
      Object.assign(this, { plan, levelOf })
    }
    Object.assign(this, { isExplored, isCleared, hasLoot, here: this.atlas.find(line) })
    const piles = graves.map(({ line, loot }) => ({ wing: this.atlas.find(line), loot: new Set(loot) }))
    this.#carry(carried, piles, sameDungeon)
    Object.assign(this, { piles })
    if (purse?.getBoundingClientRect().width) this.purse = placeOf(purse)
    this.#highlight = null
    this.#isStale = true
    this.#travel(resized, share)
    if (this.#hasArrived) this.#placeNames()
    this.#request()
  }

  // The step towards a place on the page, as in step.js.
  stepAt(clientX, clientY) {
    if (!this.#journey || this.#clock < this.#journey.until) return null
    const { left, top } = this.element.getBoundingClientRect()
    return stepTowards(this.atlas, this.#journey.target, { x: clientX - left, y: clientY - top }, this.isExplored)
  }

  // Lets loot fly that was found or dropped since the last time.
  #carry(carried, piles, sameDungeon) {
    const before = new Set(this.carried)
    const now = new Set(carried)
    const fly = (keys, isDropped, wingOf) => keys.slice(0, MOST_FLIGHTS).map(key => ({ kind: lootOf(key), wing: wingOf(key), isDropped, since: null }))
    const found = carried.filter(key => !before.has(key))
    const pileOf = (list, key) => list?.find(({ loot }) => loot.has(key))?.wing
    const lost = [...before].filter(key => !now.has(key) && pileOf(piles, key))
    const path = around(this.here)
    if (!sameDungeon) this.#flights = []
    else this.#flights.push(...fly(found, false, key => pileOf(this.piles, key) ?? path.find(wing => wing.key === key) ?? this.here), ...fly(lost, true, key => pileOf(piles, key)))
    this.carried = carried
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
    const whole = widen({ wing, box }, this.panel)
    if (!whole.wing.parent) box.x += sideways(whole.box, this.panel)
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
      this.#placeNames()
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
    for (const { wing } of this.piles) this.#drawPile(wing)
    this.#drawFlights(isAtRest)
    const isMoving = !this.#hasArrived || this.#labelled < 1
    const isDrawing = this.#tasks.length || this.#isStale || !this.plates.isSettled(this.#clock)
    if (isMoving || isDrawing || progress < 1 || this.#flights.length) this.#request()
  }

  #placeNames() {
    const where = {
      ...this, focus: this.names, view: this.#journey.target, isFirst: this.plan.answers,
      measure: (text, size) => { this.seen.font = `${size}px ${FONT}`; return this.seen.measureText(text).width },
    }
    const names = placeLabels(where)
    this.#labels = [...names, ...placeMoves({ ...where, names })]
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

  // Marks a place where loot can be picked up, or the way to it from the edge of the panel.
  #drawPile(wing) {
    const { seen, panel } = this
    const box = boxIn(this.#view, wing)
    const keep = (value, low, high) => Math.min(high, Math.max(low, value))
    const x = keep(box.x + box.width / 2, HEAP, panel.width - HEAP)
    const y = keep(box.y + box.height / 2, Math.min(this.focus.y + 14, panel.height - 14), panel.height - 26)
    seen.save()
    seen.shadowColor = '#ffb84d'
    seen.shadowBlur = 14 * (window.devicePixelRatio || 1)
    drawHeap(seen, x, y, HEAP)
    seen.restore()
  }

  #drawFlights(isAtRest) {
    if (!this.purse) this.#flights = []
    const goal = this.purse && { x: this.purse.x + this.purse.width / 2, y: this.purse.y + this.purse.height / 2 }
    if (isAtRest) this.#flights.filter(flight => flight.since === null).forEach((flight, i) => { flight.since = this.#clock + i * FOLLOW_MS })
    for (const { kind, wing, isDropped, since } of this.#flights) {
      if (since === null || this.#clock < since) continue
      const { x, y, width, height } = boxIn(this.#view, wing)
      const t = clamp((this.#clock - since) / FLIGHT_MS)
      const way = (isDropped ? 1 - t : t) ** 2
      const place = { x: x + width / 2, y: y + height / 2 }
      const arc = 40 * Math.sin(Math.PI * way)
      const alpha = Math.min(1, 6 * t, 6 * (1 - t))
      drawLoot(this.seen, kind, place.x + (goal.x - place.x) * way, place.y + (goal.y - place.y) * way - arc, LOOT * (1 - 0.4 * way), alpha)
    }
    this.#flights = this.#flights.filter(({ since }) => since === null || this.#clock < since + FLIGHT_MS)
  }

  #drawLabels() {
    const { seen } = this
    seen.save()
    Object.assign(seen, { textAlign: 'center', textBaseline: 'middle', lineJoin: 'round', lineWidth: 3 })
    for (const { wing, rows, size, anchor, isMove } of this.#labels) {
      const { x, y: middle } = within(boxIn(this.#view, wing), anchor)
      seen.globalAlpha = this.#labelled * (isMove ? 0.7 : this.known.has(wing) ? 1 : 0.6)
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
