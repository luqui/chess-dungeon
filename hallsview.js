import { clamp, ease, mix } from './blend.js'
import { randomFrom } from './chance.js'
import { Flame, lightOf } from './flame.js'
import { BAY, DOOR, FLOOR, HEAP, Halls, PITCH, PORTAL, STAIR, WALL } from './halls.js'
import { DIAMOND, drawHeap, drawLoot } from './loot.js'
import {
  COLD, GOLD, Light, MAGIC, arch, archway, arrow, boards, box, candle, candlelight, dangerlight, flicker, glow, lanternlight, openDoor, pawn, portcullis, resize, shade, shutDoor, steps,
  styleAt, textured, vortex, write,
} from './masonry.js'
import { BRILLIANT, GREAT } from './merit.js'
import { Stills } from './stills.js'
import { Walk } from './walk.js'

export const STEP_MS = 700
// How fast the trainee walks along a hall, per millisecond.
const PACE = 0.25
// How fast they climb the stair to town, per millisecond, and how long that takes at most.
const CLIMB = { pace: PITCH / STEP_MS, longest: 1800 }
// How long a portal takes to open.
const OPENING_MS = 900
// How long to wait between frames while nothing moves but the flames.
const REST_MS = 70
// How long the flames burn on once nothing else moves. Drawing them forever drains batteries.
const BURN_MS = 5000
// How long they take to slow down before they stop.
const CALMING_MS = 1500
const LONGEST_FRAME_MS = 50
// How much the flames burn at most between two frames, however long they rested.
const LONGEST_BURN_MS = 100
// How wide and how high a view is at its usual scale, and how high it is at least.
const VIEW = { width: 361, height: 250, least: WALL + FLOOR + 8 }
const LARGEST = 1.6
// How far the foot of the wall of the present hall is from the lower edge of the view.
const BELOW = { least: FLOOR + 6, most: 76 }
const SHARPEST = 2
const DUSK = [69, 70, 94]
// How wide the tiles of the earth around the halls are.
const EARTH = 120
const COLORS = { here: '#f3dcae', past: '#b09a74', way: '#ffe7b4', refuted: '#ff9d86', refutedPast: '#a5685c', shut: '#a9a2b8', shutPast: '#6f6a7e' }

const idOf = line => line.join(' ')
const prefersStill = () => matchMedia('(prefers-reduced-motion: reduce)').matches

// Shows the halls of a castle around the trainee, who walks from one to the next. They see the hall where they are, and
// those that they came through above it.
//
// - An open door has the name of its move, and a candle if the room behind it is cleared. A shut door has a question mark if its move is hidden, and else a dim name.
// - The door of a refuted move is boarded up, and has its name.
// - Light comes from behind the doors of moves that pay: cold with a diamond for a brilliant move, and a line of gold for any other, which is short and dim for the least.
// - A heap with an arrow floats over the doors that lead to loot that was dropped, in the hall where the trainee is. It tells how many levels down that is.
// - A portal stands in a chamber of its own, at the end of the hall that is away from the stair.
export class HallsView {
  #walk = new Walk(STEP_MS)
  #light = new Light()
  #stills = new Stills()
  #shown = null
  // The doors where the trainee stands, by halls. They are at the stair of any other.
  #posts = new Map()
  // How far they still are from there.
  #away = 0
  // How far the portals of halls have opened, from 0 to 1.
  #portals = new Map()
  // The climb to town, as { risen, arrive }, or null. `risen` is how far they are above the first hall.
  #ascent = null
  #highlight = null
  #frame = null
  #timer = null
  // When the flames stop, or null while something else moves.
  #stillAt = null
  // The time in seconds that the flames have burned for. It stands still while they rest.
  #clock = 0
  #drawnAt = null
  #lastFrame = null

  // Where the feet of the trainee are on the panel, at the scale of the view.
  trainee = null

  // The `flame` is that of the trainee's lantern. `onDraw` hears of each frame, by its time in milliseconds and how
  // many seconds the flames have burned for.
  constructor(element, { flame = new Flame(), onDraw = () => {} } = {}) {
    Object.assign(this, { element, flame, onDraw })
    this.context = element.querySelector('canvas').getContext('2d')
    new ResizeObserver(() => this.#shown && this.show(this.#shown)).observe(element)
  }

  // - `line` leads to the hall where the trainee is, and `doorsOf(line, taken)` gives the doors of a hall, as in halls.js and castle.js.
  // - `focus` is the element whose place on the page is clear.
  // - `isDanger` tells whether the trainee is in danger. The hall is red then, and those above are dark.
  // - `hasPortal` tells whether there is a portal in the hall where the trainee is, or is null while that is not known.
  // - `isBarred` tells whether a grate is down on the way back.
  show(shown) {
    this.#endAscent()
    const isElsewhere = this.#shown?.castle !== shown.castle
    if (isElsewhere) for (const known of [this.#posts, this.#portals]) known.clear()
    if (idOf(this.#shown?.line ?? []) !== idOf(shown.line)) this.#leave(this.#shown?.line ?? [], shown.line)
    this.#shown = shown
    this.#fit()
    this.#walk.go(shown.line, isElsewhere || prefersStill())
    this.halls = new Halls(shown.doorsOf, this.#walk.stops, line => ease(this.#portals.get(idOf(line)) ?? 0))
    this.#stir()
  }

  // Takes the trainee from the first hall up the stair to town. Resolves once they are out of view, or at once if that cannot be seen.
  ascend() {
    this.#endAscent()
    if (!this.view || prefersStill()) return Promise.resolve()
    return new Promise(arrive => {
      this.#ascent = { risen: 0, arrive }
      this.#stir()
    })
  }

  #endAscent() {
    this.#ascent?.arrive()
    this.#ascent = null
  }

  // They climb once they have come to the first hall and crossed it to its stair.
  #climb(ms) {
    if (!this.#ascent || !this.#walk.isDone) return
    const { line } = this.#shown
    const hall = this.halls.at(line)
    if (this.#postIn(hall)) {
      this.#away += this.#standIn(hall) - hall.bay.x
      this.#posts.delete(idOf(line))
    }
    if (this.#away) return
    const height = this.view.foot + WALL
    this.#ascent.risen += ms * Math.max(CLIMB.pace, height / CLIMB.longest)
    if (this.#ascent.risen >= height) this.#ascent.arrive()
  }

  // The step that a place on the page stands for, as in halls.js.
  stepAt(clientX, clientY) {
    if (!this.view || !this.#walk.isDone) return null
    const { left, top } = this.element.getBoundingClientRect()
    const { scale, x, y } = this.#rest
    return this.halls.stepAt(this.#shown.line, { x: (clientX - left) / scale - x, y: (clientY - top) / scale - y })
  }

  // The scale of the view once the trainee has come to their hall, and where the castle begins on the panel then.
  get #rest() {
    const { line } = this.#shown
    const { scale, middle, foot, width } = this.#viewAt(this.halls.zoomOf(line, this.view.width))
    const { x, y } = this.halls.aim(line, width)
    return { scale, x: middle - x, y: foot - y }
  }

  // The part of the window, with the sides of a DOMRect, that shows what is around a place in the castle once all is at rest.
  #partOf(x, y, width, height) {
    const { left, top } = this.element.getBoundingClientRect()
    const rest = this.#rest
    const [across, down] = [left + (rest.x + x) * rest.scale, top + (rest.y + y) * rest.scale]
    const [halfWidth, halfHeight] = [width * rest.scale / 2, height * rest.scale / 2]
    return { left: across - halfWidth, right: across + halfWidth, top: down - halfHeight, bottom: down + halfHeight }
  }

  // Where the way back from the hall of the trainee is in the window, or null if it is out of sight.
  get wayBack() {
    if (!this.view) return null
    const { bay } = this.halls.at(this.#shown.line)
    return this.#partOf(bay.x, bay.foot - WALL / 2, BAY, WALL)
  }

  // Where the first mark of a way to dropped loot is in the window, or null if there is none in sight.
  get wayToLoot() {
    const door = this.view && this.halls.at(this.#shown.line).doors.find(door => door.dropped)
    return door ? this.#partOf(door.x, door.foot - DOOR.height - HEAP.above, 2 * HEAP.reach, 2 * HEAP.reach) : null
  }

  // Whoever climbs comes out of the door that they took.
  #leave(before, line) {
    this.#highlight = null
    this.#away = 0
    if (before.length > line.length && line.every((move, i) => move === before[i])) this.#posts.set(idOf(line), before[line.length])
    else this.#posts.delete(idOf(line))
  }

  // The door where the trainee stands, or undefined at the stair. It may be the portal.
  #postIn({ line, doors }) { return [...doors, this.halls.portalOf(line)].find(door => door && door.uci === this.#posts.get(idOf(line))) }

  #standIn(hall) { return (this.#postIn(hall) ?? hall.bay).x }

  // The step by the door where the trainee stands, or null at the stair.
  get facing() {
    const door = this.#postIn(this.halls.at(this.#shown.line))
    return door ? this.halls.stepBy(door) : null
  }

  // Whether a door of the hall where the trainee is leads to dropped loot.
  get marksLoot() { return this.halls.at(this.#shown.line).doors.some(door => door.dropped) }

  // Takes the trainee to the next door, to the right if `direction` is 1 or to the left if it is -1. Returns the step by it, as `facing`.
  sidle(direction) {
    const { line } = this.#shown
    const hall = this.halls.at(line)
    const before = this.#standIn(hall)
    this.#posts.set(idOf(line), this.halls.beside(line, this.#postIn(hall)?.uci ?? null, direction))
    this.#away += before - this.#standIn(hall)
    this.#stir()
    return this.facing
  }

  highlight(step) {
    this.#highlight = step
    this.#stir()
  }

  // Finds the scale at which the view fits its place. `middle` and `foot` are where the hall is on the panel, which is
  // `panel` large, all of them at that scale.
  #fit() {
    const { width, height, left, top } = this.element.getBoundingClientRect()
    const place = this.#shown.focus.getBoundingClientRect()
    if (![width, height, place.width, place.height].every(Boolean)) {
      this.view = null
      return
    }
    const scale = Math.min(LARGEST, place.width / VIEW.width, place.height / VIEW.least)
    const high = place.height / scale
    const density = Math.min(SHARPEST, window.devicePixelRatio || 1)
    resize(this.context.canvas, Math.round(width * density), Math.round(height * density))
    this.view = {
      scale, density, width: place.width / scale, middle: (place.x - left + place.width / 2) / scale,
      foot: (place.y - top) / scale + high - clamp(high - WALL - 14, BELOW.least, BELOW.most),
      panel: { width: width / scale, height: height / scale },
    }
  }

  // The view when all is shown smaller by `zoom`.
  #viewAt(zoom) {
    const { scale, density, width, middle, foot, panel } = this.view
    return { scale: scale * zoom, density, width: width / zoom, middle: middle / zoom, foot: foot / zoom, panel: { width: panel.width / zoom, height: panel.height / zoom } }
  }

  // Opens or shuts the portal where the trainee is. Tells whether that goes on.
  #turnPortal(ms) {
    const { line, hasPortal } = this.#shown
    const [id, target] = [idOf(line), Number(!!hasPortal)]
    const open = this.#portals.get(id) ?? 0
    if (hasPortal == null || open === target) return false
    const step = prefersStill() ? 1 : ms / OPENING_MS
    this.#portals.set(id, clamp(open + Math.sign(target - open) * step, 0, 1))
    return true
  }

  // Has the map drawn from now on, until all is still again.
  #stir() {
    this.#stillAt = null
    this.#request()
  }

  #request() {
    if (this.#timer) clearTimeout(this.#timer)
    this.#timer = null
    this.#frame ??= requestAnimationFrame(now => {
      this.#frame = null
      const passed = Math.min(LONGEST_FRAME_MS, now - (this.#lastFrame ?? now))
      this.#lastFrame = now
      this.#walk.advance(passed)
      this.#away = Math.sign(this.#away) * Math.max(0, Math.abs(this.#away) - passed * Math.max(PACE, Math.abs(this.#away) / 200))
      if (!this.view || !this.element.getClientRects().length) {
        this.#lastFrame = null
        return
      }
      const isTurning = this.#turnPortal(passed)
      this.#climb(passed)
      this.#burn(now)
      this.#draw()
      this.onDraw(now, this.#clock)
      if (!this.#walk.isDone || this.#away || this.#ascent || isTurning || !this.flame.isSettled(now)) return this.#stir()
      this.#lastFrame = null
      this.#stillAt ??= now + BURN_MS
      if (now < this.#stillAt && !prefersStill()) this.#timer = setTimeout(() => this.#request(), REST_MS)
    })
  }

  // Lets the flames burn on until now. They slow down before they stop.
  #burn(now) {
    const passed = Math.min(LONGEST_BURN_MS, now - (this.#drawnAt ?? now))
    const speed = this.#stillAt === null ? 1 : clamp((this.#stillAt - now) / CALMING_MS, 0, 1)
    this.#clock += passed * speed / 1000
    this.#drawnAt = now
  }

  #draw() {
    const { context, halls } = this
    const { from, to, part } = this.#walk.place
    const t = ease(part)
    const zoom = mix(halls.zoomOf(from, this.view.width), halls.zoomOf(to, this.view.width), t)
    const { scale, density, width, middle, foot, panel } = this.#viewAt(zoom)
    const [a, b] = [halls.aim(from, width), halls.aim(to, width)]
    const pixels = scale * density
    const [x, y] = [middle - mix(a.x, b.x, t), foot - mix(a.y, b.y, t)].map(at => Math.round(at * pixels) / pixels)
    const origin = { x, y }
    const deepest = from.length > to.length ? from : to
    const isLeaving = deepest === from && from !== to
    const here = part < 0.5 ? from : to
    // The deepest hall comes up as they walk there. The others are those that are in view above it.
    const rows = Math.ceil(foot / PITCH) + 1
    const shown = Array.from({ length: Math.min(rows, deepest.length) + 1 }, (_, i) => deepest.slice(0, deepest.length - i)).reverse()
      .map(line => {
        const hall = halls.at(line)
        const strength = line.length < deepest.length || from === to ? 1 : isLeaving ? 1 - t : t
        const isWay = uci => line.length < here.length && here[line.length] === uci && line.every((move, i) => move === here[i])
        const presence = from === to ? Number(line.length === to.length) : line.length === to.length ? t : line.length === from.length ? 1 - t : 0
        return { hall, strength, presence, isHere: line.length === here.length, style: styleAt(line.length), isWay }
      }).filter(({ strength }) => strength > 0.01)
    const trainee = this.#place(from, to, t)
    this.trainee = { x: origin.x + trainee.x, y: origin.y + trainee.y }
    const scene = { shown, here, origin, deepest, panel, trainee }

    context.setTransform(pixels, 0, 0, pixels, 0, 0)
    context.save()
    context.translate(origin.x, origin.y)
    this.#drawEarth(origin, panel)
    for (const item of shown) this.#drawStairs(item, scene)
    if (!shown[0].hall.line.length) this.#drawWayToTown(shown[0])
    for (const item of shown) this.#drawChamber(item)
    for (const item of shown) this.#drawHall(item)
    context.restore()
    const dusk = `rgb(${DUSK.map(part => Math.round(part * lightOf(this.#glow).dusk)).join(',')})`
    this.#light.cast(context, { ...panel, scale: pixels }, dusk, layer => {
      layer.translate(origin.x, origin.y)
      this.#shine(layer, scene)
    })
    context.save()
    context.translate(origin.x, origin.y)
    for (const item of shown) this.#drawSigns(item, scene)
    pawn(context, scene.trainee.x, scene.trainee.y, 1.15, this.#shown.castle.color)
    context.restore()
  }

  // Where the trainee is between two halls. They cross the upper one to its door, take the stair into the bay below, and
  // cross that hall to where they stand.
  #place(from, to, t) {
    const spotIn = (hall, x) => ({ x, y: (hall.sections.find(({ from, to }) => x >= from && x <= to) ?? hall.sections.at(-1)).foot + FLOOR - 5 })
    const { halls } = this
    if (from === to) {
      const spot = spotIn(halls.at(to), this.#standIn(halls.at(to)) + this.#away)
      return { ...spot, y: spot.y - (this.#ascent?.risen ?? 0) }
    }
    const isDown = to.length > from.length
    const [upper, lower] = (isDown ? [from, to] : [to, from]).map(line => halls.at(line))
    const way = isDown ? t : 1 - t
    const { stair, bay } = lower
    if (way < 0.3) return spotIn(upper, mix(this.#standIn(upper), stair.x, way / 0.3))
    const [top, floor] = [lower.y - WALL, bay.foot + FLOOR - 5]
    if (way < 0.55) return { x: mix(stair.x, bay.x, (way - 0.3) / 0.25), y: mix(stair.foot + FLOOR - 5, top, (way - 0.3) / 0.25) }
    if (way < 0.75) return { x: bay.x, y: mix(top, floor, (way - 0.55) / 0.2) }
    return spotIn(lower, mix(bay.x, this.#standIn(lower), (way - 0.75) / 0.25))
  }

  // Draws what `paint(context)` does within a box, which only depends on what is in `parts`.
  #drawStill(parts, area, paint) {
    const { scale, density } = this.view
    this.#stills.draw(this.context, JSON.stringify(parts), scale * density, area, paint)
  }

  #drawEarth(origin, panel) {
    const [width, height] = [panel.width, panel.height].map(side => Math.ceil(side / EARTH + 1) * EARTH)
    const [x, y] = [origin.x, origin.y].map(at => -Math.ceil(at / EARTH) * EARTH)
    const { context } = this
    context.save()
    context.translate(x, y)
    this.#drawStill(['earth', width, height], { x: 0, y: 0, width, height }, still => {
      box(still, 0, 0, width, height, textured(still, 'mud', EARTH))
      box(still, 0, 0, width, height, 'rgba(14,12,18,.72)')
    })
    context.restore()
  }

  #drawSteps(from, to, style) {
    const [left, right] = [Math.min(from.x, to.x), Math.max(from.x, to.x)]
    const half = Math.max(from.width, to.width) / 2 + 2
    this.#drawStill(['steps', from, to, style], { x: left - half, y: from.y, width: right - left + 2 * half, height: to.y - from.y + 1 },
      still => steps(still, from, to, style))
  }

  // The stairs that leave a hall. One that leads to no hall in view fades into the dark.
  #drawStairs({ hall, strength, style }, { shown }) {
    const { context } = this
    for (const { uci, x, foot, isOpen } of hall.doors) {
      if (!isOpen) continue
      const next = shown.find(({ hall: { line } }) => line.length === hall.line.length + 1 && line.at(-1) === uci)
      const top = { x, y: foot + FLOOR, width: 18 }
      const seen = next?.strength ?? 0
      context.globalAlpha = Math.min(1, strength * 1.6) * (1 - seen)
      if (seen < 1) this.#drawSteps(top, { x, y: top.y + STAIR / 2, width: 18 }, { ...style, fade: 1 })
      context.globalAlpha = Math.min(1, strength * 1.6) * seen
      if (seen) this.#drawSteps(top, { x: next.hall.bay.x, y: next.hall.y - WALL, width: 18 }, style)
    }
    context.globalAlpha = 1
  }

  // The stair from town ends in the first hall.
  #drawWayToTown({ hall: { bay, y }, style }) {
    const top = y - WALL - Math.max(STAIR, 1.5 * this.view.panel.height)
    this.#drawSteps({ x: bay.x, y: top, width: 18 }, { x: bay.x, y: y - WALL, width: 18 }, style)
  }

  // The chamber of a portal comes out of the end of the hall while that opens. It is only there while the trainee is.
  #drawChamber({ hall, strength, presence, style }) {
    const portal = this.halls.portalOf(hall.line)
    if (!portal || !presence) return
    const { context } = this
    const { side } = hall
    const width = PORTAL.width * this.halls.portalAt(hall.line)
    const left = side > 0 ? portal.x - PORTAL.width / 2 : portal.x + PORTAL.width / 2 - width
    const { foot } = portal
    const area = { x: left - 5, y: foot - WALL - 5, width: width + 10, height: WALL + FLOOR + 10 }
    const paint = context => this.#paintChamber(context, { portal, hall, style, left, width })
    context.save()
    context.globalAlpha = Math.min(1, strength * 1.6) * presence
    if (width === PORTAL.width) this.#drawStill(['chamber', hall.line.length, portal, hall.x], area, paint)
    else {
      context.beginPath()
      context.rect(area.x, area.y, area.width, area.height)
      context.clip()
      paint(context)
    }
    context.restore()
  }

  #paintChamber(context, { portal, hall, style, left, width }) {
    const { foot } = portal
    box(context, left - 5, foot - WALL - 5, width + 10, WALL + FLOOR + 10, textured(context, 'brick', 46, portal.x, foot))
    box(context, left, foot - WALL, width, WALL, textured(context, style.stones[0], style.size, portal.x, foot))
    box(context, left, foot, width, FLOOR, textured(context, style.floor, style.tile, hall.x, foot, 0.62))
    shade(context, left, foot - WALL, width, WALL, [[0, 'rgba(4,3,8,.7)'], [0.4, 'rgba(4,3,8,.2)'], [1, 'rgba(4,3,8,.5)']])
    shade(context, left, foot, width, FLOOR, [[0, 'rgba(0,0,0,.6)'], [0.45, 'rgba(0,0,0,.05)'], [1, 'rgba(0,0,0,.45)']])
    arch(context, portal.x, foot, portal.width, DOOR.height, 3.5, 0)
  }

  #drawPortal(portal, open, isPointedAt) {
    const { context } = this
    context.save()
    context.globalAlpha *= open
    vortex(context, portal.x, portal.foot, portal.width, DOOR.height, this.#clock, open)
    context.globalCompositeOperation = 'lighter'
    glow(context, portal.x, portal.foot - DOOR.height / 2, 40, MAGIC, isPointedAt ? 0.6 : 0.3)
    glow(context, portal.x, portal.foot + 6, 30, MAGIC, 0.7, 0.3)
    context.restore()
    if (isPointedAt) this.#outline(portal.x, portal.foot, portal.width)
  }

  #drawHall({ hall, strength, style, isWay }) {
    const { context } = this
    const { sections, bay, doors, x, side, line } = hall
    const way = doors.find(({ uci }) => isWay(uci))?.uci
    const looks = doors.map(({ uci, x, foot, width, isOpen, isRefuted }) => [uci, x, foot, width, isOpen, isRefuted])
    const [left, right] = [Math.min(...sections.map(({ from }) => from)), Math.max(...sections.map(({ to }) => to))]
    const feet = sections.map(({ foot }) => foot)
    const top = Math.min(...feet) - WALL - 5
    context.globalAlpha = Math.min(1, strength * 1.6)
    this.#drawStill(['hall', line.length, x, side, bay, sections, looks, way], {
      x: left - 5, y: top, width: right - left + 10, height: Math.max(...feet) + FLOOR + 5 - top,
    }, still => this.#paintHall(still, hall, style, way))
    context.globalAlpha = 1
  }

  #paintHall(context, { sections, bay, doors, x: middle, side, line }, style, way) {
    for (const { from, to, foot } of sections) {
      const frame = [from - 5, foot - WALL - 5, to - from + 10, WALL + FLOOR + 10]
      box(context, ...frame, textured(context, 'brick', 46, middle, foot))
      box(context, ...frame, 'rgba(8,6,10,.12)')
    }
    sections.forEach(({ from, to, foot, stone }, i) => {
      const [width, top] = [to - from, foot - WALL]
      box(context, from, top, width, WALL, textured(context, style.stones[stone], style.size, middle, foot))
      box(context, from, foot, width, FLOOR, textured(context, style.floor, style.tile, middle, foot, 0.62))
      shade(context, from, top, width, WALL, [[0, 'rgba(4,3,8,.7)'], [0.3, 'rgba(4,3,8,.25)'], [0.75, 'rgba(4,3,8,.1)'], [1, 'rgba(4,3,8,.6)']])
      shade(context, from, foot, width, FLOOR, [[0, 'rgba(0,0,0,.7)'], [0.45, 'rgba(0,0,0,.05)'], [1, 'rgba(0,0,0,.45)']])
      if (!i) return
      // A pier stands where two sections meet.
      const joint = side > 0 ? from : to
      const high = Math.min(foot, sections[i - 1].foot) - WALL
      const pier = [joint - 2.6, high, 5.2, WALL + Math.abs(foot - sections[i - 1].foot)]
      box(context, ...pier, textured(context, 'brick', 40, joint, foot))
      box(context, ...pier, 'rgba(20,14,14,.45)')
    })
    box(context, bay.x - 11, bay.foot - WALL, 22, WALL, '#050306')
    steps(context, { x: bay.x, y: bay.foot - WALL, width: 18 }, { x: bay.x, y: bay.foot + 6, width: 18 }, style)
    shade(context, bay.x - 11, bay.foot - WALL, 22, WALL, [[0, 'rgba(0,0,0,.75)'], [1, 'rgba(0,0,0,.1)']])
    for (const { uci, x, foot, width, isOpen, isRefuted } of doors) {
      arch(context, x, foot, width, DOOR.height, 3, line.length)
      if (!isOpen && !isRefuted) shutDoor(context, style.door, x, foot, width, DOOR.height)
      else if (uci === way) openDoor(context, x, foot, width, DOOR.height, '#a85a1e', '#ffcf82')
      else openDoor(context, x, foot, width, DOOR.height, '#040305', '#24150c')
      if (isRefuted) boards(context, x, foot, width, DOOR.height)
    }
  }

  // Where the candle of a door is: beside it, towards the stair.
  #candleOf({ side, doors }, { x, foot }) {
    const step = doors.length > 1 ? Math.abs(doors[1].x - doors[0].x) : DOOR.width + 8
    return { x: x - side * step / 2, y: foot - 27 }
  }

  // How danger throbs.
  get #pulse() { return 0.88 + 0.12 * Math.sin(this.#clock * 3) }

  get #glow() { return this.flame.at(this.#drawnAt).glow }

  #shine(layer, { shown, trainee }) {
    const { isDanger } = this.#shown
    const pulse = this.#pulse
    const { reach, rgb } = lightOf(this.#glow)
    glow(layer, trainee.x, trainee.y - 14, 130 * reach, rgb, 0.95 * flicker(this.#clock, 0), 0.75)
    for (const { hall, strength, presence, isHere, isWay } of shown) {
      const portal = this.halls.portalOf(hall.line)
      if (portal && presence) glow(layer, portal.x, portal.foot - 14, 85, MAGIC, this.halls.portalAt(hall.line) * presence * flicker(this.#clock, 3))
      const isShutOff = isDanger && !isHere
      if (isHere && isDanger) {
        dangerlight(layer, hall.x, hall.y - 12, 250, 0.8 * strength * pulse, 0.45)
        dangerlight(layer, hall.bay.x, hall.y - 20, 90, 0.9 * strength * pulse)
      } else if (isHere) glow(layer, hall.x, hall.y - 12, 250, rgb, 0.62 * strength * reach, 0.4)
      if (isShutOff) continue
      if (!hall.line.length) for (let y = hall.y - WALL; y > hall.y - 260; y -= 40) lanternlight(layer, hall.bay.x, y, 46, 0.4)
      for (const door of hall.doors) {
        if (door.isCleared) {
          const { x, y } = this.#candleOf(hall, door)
          candlelight(layer, x, y, 38, 0.8 * strength * flicker(this.#clock, x))
        }
        if (isWay(door.uci)) {
          candlelight(layer, door.x, door.foot - 4, 60, 0.95 * strength)
          candlelight(layer, door.x, door.foot + FLOOR + STAIR / 2, 40, 0.9 * strength)
        }
        if (door.loot === BRILLIANT) glow(layer, door.x, door.foot + 4, 40, COLD, 0.95 * strength, 0.75)
      }
    }
  }

  // What gives light itself, and what has to be read.
  #drawSigns({ hall, strength, presence, isHere, isWay }, { here }) {
    const { context } = this
    const { isDanger, isBarred } = this.#shown
    const isPlace = isHere && idOf(here) === idOf(this.#shown.line)
    context.save()
    context.globalAlpha = strength * strength * (isDanger && !isHere ? 0.35 : 1)
    this.#drawMist(hall)
    for (const door of hall.doors) {
      if (door.isCleared) {
        const { x, y } = this.#candleOf(hall, door)
        candle(context, x, y, 1, this.#clock)
      }
      this.#drawLoot(door)
      const y = door.foot - (door.loot === BRILLIANT ? 22 : 18)
      if (door.isRefuted) write(context, door.san, door.x, y, { size: 18, room: door.width - 1, color: isHere ? COLORS.refuted : COLORS.refutedPast })
      else if (door.isOpen) write(context, door.san, door.x, y, { size: 18, room: door.width - 1, color: isWay(door.uci) ? COLORS.way : isHere ? COLORS.here : COLORS.past })
      else write(context, door.isHidden ? '?' : door.san, door.x, y, { size: door.isHidden ? 19 : 18, room: door.width - 1, color: isHere ? COLORS.shut : COLORS.shutPast })
      const isPointedAt = isPlace && this.#highlight?.uci === door.uci
      const isToLoot = isPointedAt && !!this.#highlight.dropped
      if (door.dropped && presence) this.#drawGrave(door.x, door.foot - DOOR.height, door.dropped, presence, isToLoot)
      if (isPointedAt && !isToLoot) this.#outline(door.x, door.foot, door.width)
    }
    const portal = this.halls.portalOf(hall.line)
    if (portal && presence) {
      context.save()
      context.globalAlpha *= presence
      this.#drawPortal(portal, this.halls.portalAt(hall.line), isPlace && !!this.#highlight?.portal)
      context.restore()
    }
    if (isPlace && isBarred) portcullis(context, hall.bay.x, hall.bay.foot, BAY - 3, WALL, this.#pulse)
    else if (isPlace && this.#highlight?.back) this.#outline(hall.bay.x, hall.bay.foot, BAY - 6)
    context.restore()
  }

  #outline(x, foot, width) {
    const { context } = this
    archway(context, x, foot, width + 3, DOOR.height + 2)
    Object.assign(context, { strokeStyle: '#fff3d2', lineWidth: 1.8 })
    context.stroke()
  }

  #drawLoot({ loot, x, foot, width }) {
    if (!loot) return
    const { context } = this
    const isBrilliant = loot === BRILLIANT
    const rgb = isBrilliant ? COLD : GOLD
    const pulse = 0.82 + 0.18 * Math.sin(this.#clock * 2.2 + x)
    context.save()
    context.globalCompositeOperation = 'lighter'
    if (!isBrilliant) {
      const { reach, light } = loot === GREAT ? { reach: 1, light: 1 } : { reach: 0.4, light: 0.6 }
      const sill = reach * (width - 4)
      glow(context, x, foot, width * 0.62 * reach, rgb, 0.7 * light * pulse, 0.28)
      box(context, x - sill / 2, foot - 1.1, sill, 1.3, `rgba(${rgb},${0.8 * light * pulse})`)
      return context.restore()
    }
    archway(context, x, foot, width - 0.5, DOOR.height - 0.5)
    Object.assign(context, { strokeStyle: `rgba(${rgb},${0.62 * pulse})`, lineWidth: 1.2 })
    context.stroke()
    context.beginPath()
    for (const [dx, dy] of [[-0.5, 0], [0.5, 0], [0.85, FLOOR], [-0.85, FLOOR]]) context.lineTo(x + dx * width, foot + dy)
    const beam = context.createLinearGradient(0, foot, 0, foot + FLOOR)
    beam.addColorStop(0, `rgba(${rgb},${0.55 * pulse})`)
    beam.addColorStop(1, `rgba(${rgb},0)`)
    context.fillStyle = beam
    context.fill()
    context.restore()
    drawLoot(context, DIAMOND, x, foot - 7, 13)
  }

  // Marks the way down to `count` elos that were dropped below, over a door whose top is at a place. It grows, and its arrow
  // runs down through the door, while the trainee points at it.
  #drawGrave(x, top, count, alpha, isLit) {
    const { context } = this
    const y = top - HEAP.above + 2.5 * Math.sin(this.#clock * 2.5)
    context.save()
    context.globalAlpha *= alpha
    context.globalCompositeOperation = 'lighter'
    glow(context, x, y - 4, isLit ? 44 : 20, GOLD, isLit ? 1 : 0.5)
    context.globalCompositeOperation = 'source-over'
    drawHeap(context, x, y - 3, isLit ? 27 : 19)
    const run = isLit ? (this.#clock * 14) % 11 : 0
    for (let i = 0; i < (isLit ? 5 : 1); i++) arrow(context, x, y + 12 + 11 * i + run, isLit ? 6 : 4.5)
    write(context, String(count), x, y - 5, { size: isLit ? 27 : 22, color: '#fff3d2', outline: 'rgba(12,6,2,.95)' })
    context.restore()
  }

  #drawMist({ line, x, y, half }) {
    const { context } = this
    const random = randomFrom(`mist ${idOf(line)}`)
    context.save()
    context.globalCompositeOperation = 'screen'
    for (let i = 0; i < 4; i++) {
      const at = (((random() + this.#clock * 0.012 * (i % 2 ? 1 : -1)) % 1) + 1) % 1
      glow(context, x - half + 2 * half * at, y + FLOOR - 1, 46, '92,104,130', 0.26 * Math.sin(Math.PI * at), 0.2)
    }
    context.restore()
  }
}
