import { lineTo, widen } from './atlas.js'
import { inside as within } from './camera.js'
import { levelInfo } from './levels.js'
import { drawLoot, lootOf } from './loot.js'

// The time per survey for working out parts of the atlas that were never in view.
const OPENING_MS = 5
// The sizes in pixels from which wings are drawn, are rough-hewn, and are looked into.
// Each of these comes in gradually, up to twice the size.
const TINY = 2.5
const ROUGH = 9
const DETAILED = 13
// How much larger than the clear part of the panel a wing is when it is all around the trainee.
const SURROUNDING = 0.3
// The size of loot, at most, and the size of a room that shows it.
const LOOT = 30
const ROOMY = 17

const clamp = t => Math.min(1, Math.max(0, t))
const smallest = box => Math.min(box.width, box.height)
const emergence = (box, size) => clamp(smallest(box) / size - 1)

// Numbers from 0 to 1 that depend only on a wing's place, so that it keeps its looks.
function noiseOf({ place }) {
  let h = place ? 1 + Math.floor(((place.x * 7919.17 + place.y * 104729.3) % 1) * 2147483645) : 7919
  return () => (h = (h * 48271) % 2147483647) / 2147483647
}

// Traces a rough-hewn room: a box with its corners cut unevenly.
function outline(context, wing, { x, y, width, height }) {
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

// Draws a wing on a canvas. The smallest ones are faint.
function drawShape(context, wing, box, { fill, alpha = 1, line, lineWidth }) {
  context.globalAlpha = alpha * emergence(box, TINY)
  context.fillStyle = fill
  outline(context, wing, box)
  context.fill()
  if (line) {
    context.strokeStyle = line
    context.lineWidth = lineWidth
    context.stroke()
  }
  context.globalAlpha = 1
}

// Draws a room that the trainee has seen.
function drawRoom(context, wing, box, { hue, isLit }) {
  context.save()
  context.shadowColor = isLit ? 'hsl(35 95% 60% / 0.7)' : 'rgb(0 0 0 / 0.9)'
  context.shadowBlur = Math.min(10, 2 + smallest(box) / 5) * (window.devicePixelRatio || 1)
  drawShape(context, wing, box, { fill: `hsl(${hue} ${isLit ? '58% 54%' : '20% 22%'})` })
  context.restore()
}

// Lets a wing shine, over what is drawn of it.
export const drawGlow = (context, wing, box, hue, alpha) => drawShape(context, wing, box, { fill: `hsl(${hue} 70% 80%)`, alpha })

function drawFallen(context, box) {
  const [x, y, size] = [box.x + box.width / 2, box.y + box.height / 2, Math.min(24, 0.8 * smallest(box))]
  Object.assign(context, { fillStyle: '#ff6b57', strokeStyle: '#000', lineWidth: 2 })
  context.beginPath()
  if (size < 8) {
    context.arc(x, y, 2, 0, 2 * Math.PI)
    context.stroke()
    context.fill()
    return
  }
  Object.assign(context, { font: `${size}px sans-serif`, textAlign: 'center', textBaseline: 'middle' })
  context.strokeText('\u265A\uFE0E', x, y)
  context.fillText('\u265A\uFE0E', x, y)
}

// What lies in a view of the atlas:
// - `shapes` are the things to draw, in order, as { layer, draw(context) }. The undiscovered
//   part is on the layer 'deep', and the rooms that the trainee has seen are on 'seen'.
// - `known` are the wings that the trainee has seen.
// - `rooms` maps the positions of the level's rooms in view to { wing, hue }.
// - `isFinished` tells whether there was time to look into everything. If not, a later
//   survey gets further.
// - `isWaiting` tells whether parts of the atlas were missing.
//
// It is told about the dungeon as MapView.show is. `dropped` holds the rooms whose loot is
// elsewhere.
export class Survey {
  shapes = []
  known = new Set()
  rooms = new Map()
  isFinished = true
  isWaiting = false
  #marks = []
  #spent = 0

  constructor(view, { atlas, plan, panel, focus, levelOf, isExplored, isCleared, dropped }) {
    Object.assign(this, { atlas, panel, focus, levelOf, isExplored, isCleared, dropped })
    // Whether the trainee moves first.
    this.isFirst = plan.answers
    const top = widen(view, panel)
    // The wing of uncharted moves shares the plan of the one around it.
    const itsPlan = lineTo(top.wing).reduce((part, uci) => part?.rooms.find(r => r.uci === uci), plan) ?? null
    this.#visit(top.wing, top.box, itsPlan)
    this.shapes.push(...this.#marks)
  }

  #isHidden({ x, y, width, height }) {
    return Math.min(width, height) < TINY || x > this.panel.width || y > this.panel.height || x + width < 0 || y + height < 0
  }

  #add(layer, wing, box, looks) {
    if (looks.alpha === 0) return
    this.shapes.push({ layer, draw: context => drawShape(context, wing, box, looks) })
  }

  // Visits a wing and what is in it. `plan` is its part of the level, if it has any.
  #visit(wing, box, plan) {
    if (this.#isHidden(box)) return
    if (!plan) return this.#visitUnplanned(wing, box, false)
    if (!wing.uncharted) {
      if (plan.state !== 'dark') this.known.add(wing)
      if (plan.state !== 'cleared') this.#addLoot(wing, box, plan.state === 'dark' ? 'deep' : 'seen')
      if (plan.fallen) this.#marks.push({ layer: 'seen', draw: context => drawFallen(context, box) })
      if (!plan.rooms.length) {
        this.#addRoom(wing, box, plan)
        return this.#visitParts(wing, box, plan.state !== 'dark')
      }
      if (plan.state === 'cleared' && wing.parent) this.#add('deep', wing, box, { fill: `hsl(${this.#hueOf(plan.key)} 58% 54% / 0.3)` })
    }
    const isOffBook = room => !wing.wings.some(w => w.uci === room.uci)
    for (const next of this.#open(wing) ?? []) {
      const beyond = next.uncharted ? plan.rooms.some(isOffBook) && plan : plan.rooms.find(r => r.uci === next.uci)
      this.#visit(next, within(box, next.place), beyond || null)
    }
  }

  // Opens a wing if there is time for it.
  #open(wing) {
    if (wing.wings) return this.atlas.open(wing)
    if (this.#spent >= OPENING_MS) {
      this.isFinished = false
      return null
    }
    const start = performance.now()
    const wings = this.atlas.open(wing)
    this.#spent += performance.now() - start
    this.isWaiting ||= !wings
    return wings
  }

  // Visits a wing that is not part of the level. `isLit` tells whether a room around it is,
  // and `alpha` how far what is around it has given way to its parts.
  #visitUnplanned(wing, box, isLit, alpha = 1) {
    if (this.#isHidden(box)) return
    const { uncharted, parent } = wing
    const isExplored = wing.uci && this.isExplored(wing)
    // Where the trainee has been, they see all the ways on.
    if (uncharted && (!parent.parent || this.isExplored(parent))) return this.#visitParts(wing, box, isLit, alpha)
    // The moves that the book leaves out are not looked into before they are played.
    const isClosed = !isExplored && (isLit || uncharted || parent?.uncharted)
    if (isExplored) this.#addTrodden(wing, box, isLit, alpha)
    if (isExplored && !this.isCleared(wing)) this.#addLoot(wing, box, 'seen', alpha)
    if (isLit) {
      const fill = `rgb(0 0 0 / ${isExplored ? 0 : 0.4})`
      this.#add('seen', wing, box, { fill, line: 'rgb(0 0 0 / 0.28)', lineWidth: 0.8, alpha })
    } else if (!isExplored) this.#addUndiscovered(wing, box, isClosed ? alpha : alpha * (1 - emergence(box, DETAILED)))
    if (!isClosed) this.#visitParts(wing, box, isLit, alpha)
  }

  #visitParts(wing, box, isLit, alpha = 1) {
    const share = alpha * emergence(box, DETAILED)
    if (!share) return
    for (const next of this.#open(wing) ?? []) this.#visitUnplanned(next, within(box, next.place), isLit, share)
  }

  #hueOf(key) { return levelInfo(this.levelOf(key)).hue }

  // Marks where the trainee has been. The mark fades from the ground that they are further inside of.
  #addTrodden(wing, box, isLit, alpha) {
    const excess = Math.max(box.width / this.focus.width, box.height / this.focus.height) - 1
    const light = `hsl(${this.#hueOf(wing.key)} 58%`
    const fill = isLit ? `${light} 66% / 0.2)` : this.isCleared(wing) ? `${light} 54% / 0.4)` : 'rgb(214 200 170 / 0.13)'
    this.#add('seen', wing, box, { fill, alpha: alpha * (1 - clamp(excess / SURROUNDING)) })
  }

  // Shows the loot of a room in its corner, if it is a room with loot.
  #addLoot(wing, box, layer, alpha = 1) {
    const share = alpha * emergence(box, ROOMY)
    const isRoom = (lineTo(wing).length % 2 === 0) === this.isFirst
    if (!share || !wing.parent || !isRoom) return
    const { key } = this.atlas.enter(wing.parent, wing.uci)
    if (this.dropped.has(key)) return
    const size = Math.min(LOOT, 0.45 * smallest(box))
    const [x, y] = [box.x + box.width - 0.7 * size, box.y + box.height - 0.7 * size]
    this.#marks.push({ layer, draw: context => drawLoot(context, lootOf(key), x, y, size, share) })
  }

  #addUndiscovered(wing, box, alpha) {
    if (!alpha) return
    const fill = `rgb(0 0 0 / ${0.25 + 0.3 * noiseOf(wing)()})`
    this.#add('deep', wing, box, { fill, line: 'rgb(200 195 185 / 0.17)', lineWidth: 0.6, alpha })
  }

  #addRoom(wing, box, { key, state }) {
    const hue = this.#hueOf(key)
    this.rooms.set(key, { wing, hue })
    if (state === 'dark') this.#add('deep', wing, box, { fill: 'rgb(0 0 0 / 0.6)', line: `hsl(${hue} 45% 62% / 0.75)`, lineWidth: 1 })
    else this.shapes.push({ layer: 'seen', draw: context => drawRoom(context, wing, box, { hue, isLit: state === 'cleared' }) })
  }
}
