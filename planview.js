import { finalRooms, layoutPlan, whereabouts } from './floorplan.js'
import { levelInfo } from './levels.js'

const OUTLINE = 1
// The smallest side of a room that is worth marking.
const MARK_SIZE = 7

const round = v => Math.round(v * 10) / 10

// Numbers from 0 to 1 that depend only on a name, so that a room keeps its shape.
function noiseOf(name) {
  let h = 7
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 2147483647
  return () => (h = (h * 48271) % 2147483647) / 2147483647
}

// A rough-hewn room: a box with its corners cut unevenly.
function outlineOf({ x, y, width, height }, name) {
  const noise = noiseOf(name)
  const cut = () => Math.min(width, height) * (0.1 + 0.16 * noise())
  const [right, bottom] = [x + width, y + height]
  const points = [
    [x + cut(), y], [right - cut(), y], [right, y + cut()], [right, bottom - cut()],
    [right - cut(), bottom], [x + cut(), bottom], [x, bottom - cut()], [x, y + cut()],
  ]
  return `M${points.map(p => p.map(round).join(' ')).join('L')}Z`
}

// Every wing where a life was lost, in the box it takes up.
const fallenIn = wing => [...(wing.node.fallen ? [wing] : []), ...wing.rooms.flatMap(fallenIn)]

// Shows a dungeon's plan in an SVG element, and where a path of positions has led.
export class PlanView {
  #drawn = {}
  #cleared = new Set()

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
    const layout = layoutPlan(plan, { x: 2, y: 2, width: width - 4, height: height - 4 })
    const isCleared = room => room.node.state === 'cleared'
    const [lit, unlit] = [finalRooms(layout).filter(isCleared), finalRooms(layout).filter(r => !isCleared(r))]
    const cleared = new Set(lit.map(r => r.node.key))
    const sameDungeon = this.#drawn.plan?.answers === plan.answers
    const shape = ({ node: { key, state }, box }) => {
      const kindled = sameDungeon && cleared.has(key) && !this.#cleared.has(key) ? ' kindled' : ''
      return `<path class="${state}${kindled}" style="--hue: ${levelInfo(levelOf(key)).hue}" d="${outlineOf(box, key)}"/>`
    }
    const mark = ({ box: { x, y, width: w, height: h } }) => {
      const size = Math.min(w, h, 16)
      return size < MARK_SIZE ? `<circle class="fallen" cx="${round(x + w / 2)}" cy="${round(y + h / 2)}" r="2"/>`
        : `<text class="fallen" x="${round(x + w / 2)}" y="${round(y + h / 2)}" font-size="${round(size)}">&#9818;&#xFE0E;</text>`
    }
    this.svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
    this.svg.innerHTML =
      `<g class="rooms">${unlit.map(shape).join('')}<g class="lit">${lit.map(shape).join('')}</g></g>${fallenIn(layout).map(mark).join('')}<rect class="here" rx="3"/>`
    this.#drawn = { plan, width, height, layout, rooms: [...unlit, ...lit], elements: [...this.svg.querySelectorAll('.rooms path')] }
    this.#cleared = cleared
  }
}
