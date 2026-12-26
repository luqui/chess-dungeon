import { finalRooms, footprint, layoutPlan, movesBetween, newlyCleared, whereabouts } from './floorplan.js'
import { levelInfo } from './levels.js'

const OUTLINE = 1
// The smallest side of a room that is worth marking.
const MARK_SIZE = 7

const MARGIN = 3
const MOVE_MS = 1200

const round = v => Math.round(v * 10) / 10

// Numbers from 0 to 1 that depend only on a name, so that a room keeps its shape.
function noiseOf(name) {
  let h = 7
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 2147483647
  return () => (h = (h * 48271) % 2147483647) / 2147483647
}

// A rough-hewn room: a box with its corners cut unevenly.
function outlineOf({ x, y, width, height }, name, roughness = 0.1) {
  const noise = noiseOf(name)
  const cut = () => Math.min(width, height) * roughness * (1 + 1.6 * noise())
  const [right, bottom] = [x + width, y + height]
  const points = [
    [x + cut(), y], [right - cut(), y], [right, y + cut()], [right, bottom - cut()],
    [right - cut(), bottom], [x + cut(), bottom], [x, bottom - cut()], [x, y + cut()],
  ]
  return `M${points.map(p => p.map(round).join(' ')).join('L')}Z`
}

// Hatching for the solid rock around the dungeon, as on hand-drawn maps.
const ROCK = `<defs><pattern id="rock" width="14" height="14" patternUnits="userSpaceOnUse">
  <path d="M1 5l4-4M3 6l3-3M8 2l4 3M8 5l3 2M2 9l3 4M5 9l2 3M9 12l4-4M11 13l2-2"/></pattern></defs>
  <rect class="rock" width="100%" height="100%" fill="url(#rock)"/>`

// Every wing where a life was lost, in the box it takes up.
const fallenIn = wing => [...(wing.node.fallen ? [wing] : []), ...wing.rooms.flatMap(fallenIn)]

const countRooms = ({ rooms }) => (rooms.length ? rooms.reduce((sum, r) => sum + countRooms(r), 0) : 1)

// Shows a dungeon's plan in an SVG element, and where a path of positions has led.
export class PlanView {
  #drawn = {}

  constructor(svg) { this.svg = svg }

  // `levelOf` maps a room's position to its level.
  draw(plan, path, levelOf) {
    const { width, height } = this.svg.getBoundingClientRect()
    const drawn = this.#drawn
    if (drawn.plan !== plan || drawn.width !== width || drawn.height !== height || !this.svg.querySelector('.rooms')) {
      this.#build(plan, width, height, levelOf)
    }
    const here = whereabouts(this.#drawn.layout, path)
    const inside = new Set(finalRooms(here))
    const outside = here !== this.#drawn.layout
    this.#drawn.rooms.forEach((room, i) =>
      this.#drawn.elements[i].classList.toggle('away', outside && !inside.has(room)))
    const { x, y, width: w, height: h } = here.box
    const frame = this.svg.querySelector('.here')
    frame.classList.toggle('inside', outside)
    Object.entries({ x: x - OUTLINE, y: y - OUTLINE, width: w + 2 * OUTLINE, height: h + 2 * OUTLINE })
      .forEach(([name, value]) => frame.style.setProperty(name, `${round(value)}px`))
  }

  #build(plan, width, height, levelOf) {
    const panel = { x: MARGIN, y: MARGIN, width: width - 2 * MARGIN, height: height - 2 * MARGIN }
    const ground = footprint(countRooms(plan), panel)
    const layout = layoutPlan(plan, ground)
    const isCleared = room => room.node.state === 'cleared'
    const [lit, unlit] = [finalRooms(layout).filter(isCleared), finalRooms(layout).filter(r => !isCleared(r))]
    const before = this.#drawn.plan?.answers === plan.answers ? this.#drawn.layout : null
    const fresh = new Set(before ? newlyCleared(before, layout) : [])
    const shape = room => {
      const { node: { key, state }, box } = room
      const kindled = fresh.has(room) ? ' kindled' : ''
      return `<path class="${state}${kindled}" style="--hue: ${levelInfo(levelOf(key)).hue}" d="${outlineOf(box, key)}"/>`
    }
    const mark = ({ box: { x, y, width: w, height: h } }) => {
      const size = Math.min(w, h, 16)
      return size < MARK_SIZE ? `<circle class="fallen" cx="${round(x + w / 2)}" cy="${round(y + h / 2)}" r="2"/>`
        : `<text class="fallen" x="${round(x + w / 2)}" y="${round(y + h / 2)}" font-size="${round(size)}">&#9818;&#xFE0E;</text>`
    }
    this.svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
    const floor = { x: ground.x - MARGIN, y: ground.y - MARGIN, width: ground.width + 2 * MARGIN, height: ground.height + 2 * MARGIN }
    this.svg.innerHTML = `${ROCK}<path class="ground" d="${outlineOf(floor, 'ground', 0.05)}"/>` +
      `<g class="rooms">${unlit.map(shape).join('')}<g class="lit">${lit.map(shape).join('')}</g></g>${fallenIn(layout).map(mark).join('')}<rect class="here" rx="3"/>`
    this.#drawn = { plan, width, height, layout, rooms: [...unlit, ...lit], elements: [...this.svg.querySelectorAll('.rooms path')] }
    if (before && !matchMedia('(prefers-reduced-motion: reduce)').matches) this.#move(before)
  }

  #move(before) {
    const { layout, rooms, elements } = this.#drawn
    const slide = (element, from, to) => {
      const [sx, sy] = [from.width / to.width, from.height / to.height]
      const start = `translate(${from.x - to.x * sx}px, ${from.y - to.y * sy}px) scale(${sx}, ${sy})`
      element.animate([{ transform: start }, { transform: 'none' }], { duration: MOVE_MS, easing: 'ease-in-out' })
    }
    slide(this.svg.querySelector('.ground'), before.box, layout.box)
    const elementOf = new Map(rooms.map((room, i) => [room, elements[i]]))
    for (const { room, from, to } of movesBetween(before, layout)) slide(elementOf.get(room), from, to)
  }
}
