import { clamp } from './blend.js'
import { chanceOf, randomFrom } from './chance.js'
import { BRILLIANT } from './merit.js'

// The sizes of a hall seen from the front: its wall, its floor, and the stair down to the next one.
export const WALL = 54, FLOOR = 25, STAIR = 35, PITCH = WALL + FLOOR + STAIR
export const DOOR = { width: 26, height: 42 }
// The heap that marks the way to dropped loot: how far its middle is above the door, and how far from there one may point at it.
export const HEAP = { above: 12, reach: 14 }
// The chamber of a portal, beyond the end of a hall that is away from its stair.
export const PORTAL = { width: 46, door: 28 }
// The widest that a hall gets.
export const WIDEST = 347
// The bay at one end of a hall, where the stair comes down.
export const BAY = 27
const DOORWAY = 34.5
const GAP = 6
// How far a stair goes to the side, if it does, and how much one section of a hall is above or below the next.
const JOG = 26
const RISE = 4
// How near a door one may point, and how near the edge of the view a door that must show may be.
const REACH = 6
const EDGE = 18

// From left to right, in a hall that reaches to one `side` of its stair.
const arranged = (doors, side) => (side > 0 ? doors
  : [...doors.filter(({ isAddition }) => isAddition).reverse(), ...doors.filter(({ isAddition }) => !isAddition)])

const chance = (name, line) => chanceOf(`${name} ${line.join(' ')}`)

// Where the halls along lines of moves are. A line stands for the hall that it leads to. Each hall is one level below
// the one before, and is dug from its stair back under that one. Halls were built on in sections of a few doors.
//
// `doorsOf(line, taken)` gives the doors of a hall, which have a `uci` each, from left to right, but for each that `isAddition`. Those come last, and
// are at the end away from the stair, so that no other door moves. The `taken` moves from
// there are those of the `ways`, which are lines, and must be among them. Only halls on these ways exist. The origin is the middle of
// the first hall, at the foot of its wall, and `y` grows downwards.
//
// `portalAt(line)` tells how far the portal of a hall has opened, from 0 to 1.
export class Halls {
  #known = new Map()

  constructor(doorsOf, ways, portalAt = () => 0) { Object.assign(this, { doorsOf, ways, portalAt }) }

  // A hall, as { line, x, y, half, doors, sections, bay, stair }.
  // - `x` is its middle, and `half` is half its width.
  // - `doors` have the middle `x` of each, its `width`, and the `foot` it stands on. The `sections` are { from, to, foot, stone }.
  // - `bay` is where its stair arrives, as { x, foot }, and `stair` where that leaves the hall above, as { x, foot }.
  at(line) {
    const id = line.join(' ')
    if (!this.#known.has(id)) this.#known.set(id, this.#build(line))
    return this.#known.get(id)
  }

  #build(line) {
    const isAlong = way => way.length > line.length && line.every((move, i) => move === way[i])
    const doors = this.doorsOf(line, [...new Set(this.ways.filter(isAlong).map(way => way[line.length]))])
    const step = Math.min(DOORWAY, (WIDEST - BAY) / Math.max(1, doors.length))
    const half = (BAY + doors.length * step) / 2
    const above = line.length ? this.at(line.slice(0, -1)) : null
    const stair = above?.doors.find(({ uci }) => uci === line.at(-1)) ?? null
    const side = !above ? 1 : Math.sign(above.x - stair.x) || (chance('side', line) < 0.5 ? -1 : 1)
    const landing = !above ? 0 : stair.x + (half < WIDEST / 2 - 30 && chance('jog', line) < 0.65 ? side * JOG : 0)
    const x = above ? landing + side * (half - BAY / 2) : 0
    const y = line.length * PITCH
    const sections = this.#sections(line, doors.length, step).map(({ from, to, rise, stone }) => {
      const ends = [from, to].map(at => x + side * (at - half))
      return { from: Math.min(...ends), to: Math.max(...ends), foot: y + rise, stone }
    })
    const footAt = x => sections.find(({ from, to }) => x >= from - 1e-6 && x <= to + 1e-6).foot
    const first = x - half + (side > 0 ? BAY : 0)
    const bay = x - side * (half - BAY / 2)
    return {
      line, x, y, half, side, sections, stair, bay: { x: bay, foot: footAt(bay) },
      doors: arranged(doors, side).map((door, i) => {
        const x = first + (i + 0.5) * step
        return { ...door, x, foot: footAt(x), width: Math.min(DOOR.width, step - GAP) }
      }),
    }
  }

  // From the bay on: how far each section reaches, how much lower it is, and which stone it has.
  #sections(line, count, step) {
    const random = randomFrom(`sections ${line.join(' ')}`)
    random()
    const sections = []
    for (let i = 0, rise = 0; i < count || !sections.length;) {
      const left = count - i
      const next = i + (left <= 3 ? left : 2 + Math.floor(random() * Math.min(3, left - 2)))
      if (i) rise = rise ? 0 : random() < 0.5 ? -RISE : RISE
      sections.push({ from: i ? BAY + i * step : 0, to: BAY + next * step, rise, stone: i ? Math.floor(random() * 3) : 0 })
      i = next
    }
    return sections
  }

  // The portal of a hall, as a door with `isPortal`, or null.
  portalOf(line) {
    if (!this.portalAt(line)) return null
    const { x, half, side, sections } = this.at(line)
    return { uci: 'portal', isPortal: true, x: x + side * (half + PORTAL.width / 2), foot: sections.at(-1).foot, width: PORTAL.door }
  }

  // The middle of a hall and half its width, with the chamber of its portal as far as that is open.
  #reach(line) {
    const { x, half, side } = this.at(line)
    const more = this.portalAt(line) * PORTAL.width / 2
    return { x: x + side * more, half: half + more }
  }

  // How much smaller than usual a hall has to be shown, so that it fits a view of some width with its portal.
  zoomOf(line, width) { return this.portalAt(line) ? Math.min(1, width / (2 * this.#reach(line).half + 8)) : 1 }

  // The middle of a view of some width on a hall. It has the whole hall, and the way back. Where there is space to
  // spare, it leans to the hall above.
  aim(line, width) {
    const { y, stair } = this.at(line)
    const { x, half } = this.#reach(line)
    if (!stair) return { x, y }
    const slack = Math.max(0, width / 2 - 4 - half)
    const lean = clamp(this.at(line.slice(0, -1)).x, x - slack, x + slack)
    return { x: clamp(lean, stair.x + EDGE - width / 2, stair.x - EDGE + width / 2), y }
  }

  // What pointing at a place means to someone in a hall: a door, as { uci }, or as { fog: true, isBrilliant } if its move is hidden,
  // the portal, as { portal: true }, or the way back, as { back: true }. The heap over a door that is not hidden is { uci, depthOfGrave }, which leads all the way down to the loot. Everything else above the hall is the way back, and so is its stair.
  stepAt(line, { x, y }) {
    const { half, doors, bay, ...hall } = this.at(line)
    const back = { back: true }
    const marked = doors.find(door => door.depthOfGrave && Math.abs(door.x - x) <= Math.min(HEAP.reach, door.width / 2 + GAP / 2) &&
      Math.abs(door.foot - DOOR.height - HEAP.above - y) <= HEAP.reach)
    if (marked) return this.stepToLoot(marked)
    if (y < hall.y - WALL - RISE) return back
    if (Math.abs(x - bay.x) <= BAY / 2 && y < hall.y + FLOOR) return back
    const portal = this.portalOf(line)
    if (portal && Math.abs(x - portal.x) < PORTAL.width / 2 && y < hall.y + FLOOR + RISE) return this.stepBy(portal)
    if (Math.abs(x - hall.x) > half + REACH || y > hall.y + FLOOR + STAIR) return null
    const door = doors.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a), { x: Infinity })
    if (Math.abs(door.x - x) > door.width / 2 + REACH) return null
    return this.stepBy(door)
  }

  stepToLoot(door) {
    const step = this.stepBy(door)
    return step.fog ? step : { ...step, depthOfGrave: door.depthOfGrave }
  }

  // What it means to go through a door, or the portal.
  stepBy({ uci, isHidden, isPortal, loot }) { return isPortal ? { portal: true } : isHidden ? { fog: true, isBrilliant: loot === BRILLIANT } : { uci } }

  // The door next to another in a hall, or the portal, to the right if `direction` is 1 or to the left if it is -1. Null is the stair.
  beside(line, uci, direction) {
    const { doors, bay } = this.at(line)
    const spots = [{ uci: null, x: bay.x }, ...doors, this.portalOf(line)].filter(Boolean).sort((a, b) => a.x - b.x)
    const at = spots.findIndex(spot => spot.uci === uci)
    return spots[clamp(at + direction, 0, spots.length - 1)].uci
  }
}
