import { START } from './book.js'
import { chanceOf } from './chance.js'
import { BRILLIANT } from './merit.js'

// The most that a picture is high.
export const TALLEST = 420
// The least height that the rows of a deep castle fit in at full size.
const LEAST = 330
const MARGIN = 6
const BOTTOM = 14
const HALL = { wall: 50, foot: 66, floor: 8, pitch: 86, least: 44, margin: 60, perDoor: 34 }
const ROOM = { wall: 19, floor: 3, pitch: 48, dip: 8, least: 8 }
export const SIGN = { height: 11, size: 11, hall: 15, pad: 7, pitch: 18 }
// The widest that a flight of stairs is.
export const STAIR = 16
// The smallest that signs may be, next to their full size.
const LEGIBLE = 0.75
const DOOR = { widest: 24, room: 6, shut: 10, alone: 27, share: 0.34 }
const GAP = { least: 1.5, most: 7 }

const sum = (list, of) => list.reduce((total, item) => total + of(item), 0)
const short = name => name.replace(/ (Defense|Opening|Game|Attack)$/, '')

// All that was found of a castle, as the first hall of a tree. Each hall is there once, where the shortest way leads.
// A hall has its `key`, the `line` there, `parent`, `depth`, `kids` by their doors from left to right, and `doors` as in castle.js.
export function explored(castle) {
  const root = { key: START, line: [], parent: null, depth: 0, isCleared: true }
  const nodes = new Map([[START, root]])
  for (const node of nodes.values()) {
    node.doors = castle.doors(node.line)
    node.kids = []
    for (const { uci, key, isOpen, san, isCleared } of node.doors) {
      if (!isOpen || nodes.has(key)) continue
      const kid = { key, line: [...node.line, uci], san, isCleared, parent: node, depth: node.depth + 1 }
      node.kids.push(kid)
      nodes.set(key, kid)
    }
  }
  return nodes
}

// The keys of the explored halls where a brilliant move is left to be found.
export const gemsOf = nodes => [...nodes.values()].filter(({ doors }) => doors.some(({ loot }) => loot === BRILLIANT)).map(({ key }) => key)

// Places numbers that ascend by `gaps` at least, within a range, as near to where they want to be as they can.
export function arrange(wanted, gaps, low, high) {
  let offset = 0
  const offsets = wanted.map((_, i) => (offset += i ? gaps[i - 1] : 0))
  const blocks = []
  wanted.forEach((want, i) => {
    blocks.push({ mean: want - offsets[i], count: 1 })
    while (blocks.length > 1 && blocks.at(-2).mean > blocks.at(-1).mean) {
      const [a, b] = blocks.splice(-2)
      blocks.push({ mean: (a.mean * a.count + b.mean * b.count) / (a.count + b.count), count: a.count + b.count })
    }
  })
  return blocks.flatMap(({ mean, count }) => Array(count).fill(mean))
    .map((place, i) => Math.max(low, Math.min(high - offset, place)) + offsets[i])
}

// The names to put up, by the halls where the openings begin that much was found of.
function signsOf(nodes, nameOf, isOnWay) {
  const signs = new Map()
  const all = [...nodes.values()]
  // Halls count where there was a choice.
  for (const node of all) {
    node.size = node.parent?.kids.length === 1 ? 0 : 1
    node.family = nameOf(node.key)?.split(/[:,]/)[0] ?? node.parent?.family
  }
  for (const node of all.toReversed()) if (node.parent) node.parent.size += node.size
  const least = Math.max(3, all[0].size / 40)
  const halls = all.filter(node => node.parent && node.family && node.family !== node.parent.family && (node.size >= least || isOnWay(node)))
  const named = new Set()
  for (const node of halls.sort((a, b) => isOnWay(b) - isOnWay(a) || b.size - a.size)) {
    const name = short(node.family)
    if (!named.has(name)) signs.set(node, name)
    named.add(name)
  }
  return signs
}

// A hall with those that the only ways on lead to, one after the other, as `members`. The others below are its `kids`,
// joined likewise. The first two levels are never joined.
function joined(node, row = 0) {
  const members = [node]
  if (row > 1) while (members.at(-1).kids.length === 1) members.push(members.at(-1).kids[0])
  const { key, doors, isCleared, san, size } = node
  const last = members.at(-1)
  return { key, doors, isCleared, san, size: Math.max(1, size), members, depth: last.depth, kids: last.kids.map(kid => joined(kid, row + 1)) }
}

const rowsOf = ({ kids }) => 1 + Math.max(0, ...kids.map(rowsOf))

// The largest ratio up to 1 between numbers, the first of which is itself, that keeps the sum of `count` below `most`.
function ratioFor(count, most) {
  let [low, high] = [0, 1]
  const total = ratio => Array.from({ length: count }, (_, i) => ratio ** (i + 1)).reduce((a, b) => a + b, 0)
  if (total(1) <= most) return 1
  for (let i = 0; i < 30; i++) {
    const middle = (low + high) / 2
    if (total(middle) <= most) low = middle
    else high = middle
  }
  return low
}

// How much the rooms of a row are out of place, from 0 to 1.
const disorderAt = row => Math.min(1, Math.max(0, (row - 2) / 3))

// The way that a flight goes straight from one place down to another. All flights of a row lean between the same two
// heights, so that none cross.
const flight = (from, to, high, low) =>
  [from, { x: from.x, y: high }, { x: to.x, y: low }, to].filter(({ y }, i, path) => !i || y > path[i - 1].y)

// Where all the halls that were found are, when the whole castle is seen from afar. Deeper halls are lower. Moves are
// in the same order from left to right as their doors, so that no stairs cross. Where there was no choice, many halls
// are one room. If it is still too deep for `TALLEST`, the lower rows get smaller and smaller.
//
// `tallest` is the most that this one is high. `nodes` are from explored(), `way` is the key of the hall to mark the way to, if any, `nameOf(key)` gives the name of
// an opening, and `widthOf(text, size)` the width of its sign. Returns { width, height, rooms, placeOf }.
// - A room is { nodes, row, depth, scale, x, width, top, foot, bottom, sign, isOnWay, isHall, doors, stairs }. Its floor is from `foot` to `bottom`. Its `nodes` have
//   the halls that are one as `members`. Small rooms next to each other
//   are one room where there is not enough space.
// - Its `doors` are { x, width, nodes, isOnWay }, and `isRefuted` in halls. A shut one has no `nodes`. In small rooms several halls may share a door.
// - Its `stairs` are { path, width }, which lead straight down along the points { x, y } of the `path`.
// - `placeOf(key)` is the room that a hall is part of.
export function layoutWarren(nodes, { width, tallest = TALLEST, way = null, nameOf, widthOf }) {
  const onWay = new Set()
  for (let node = nodes.get(way); node; node = node.parent) onWay.add(node)
  const isOnWay = ({ members }) => members.some(node => onWay.has(node))
  const signs = signsOf(nodes, nameOf, node => onWay.has(node))
  const signOf = ({ members }) => signs.get(members.find(node => signs.has(node))) ?? null
  const root = joined(nodes.get(START))
  const space = tallest - BOTTOM - HALL.foot - 2 * HALL.pitch - ROOM.dip
  const ratio = ratioFor(rowsOf(root) - 3, space / (ROOM.pitch + SIGN.pitch))
  const scaleAt = row => ratio ** Math.max(0, row - 2)
  const rooms = [hallOf(root, [{ path: [{ x: width / 2, y: 0 }, { x: width / 2, y: HALL.foot - HALL.wall }], width: STAIR }], width / 2, width - 2 * MARGIN, HALL.foot)]
  let [row, base] = [rooms, HALL.foot]
  for (let index = 1; ; index++) {
    const scale = scaleAt(index)
    const stairs = row.flatMap(({ doors, bottom }) => doors.flatMap(door => door.nodes.map(node => ({ node, from: { x: door.x, y: bottom, width: door.width, span: door.span } }))))
    if (!stairs.length) break
    const next = index === 1 ? firstRow(stairs) : rowOf(stairs.map(stair => roomOf(stair, scale)), disorderAt(index))
    base += index <= 2 ? HALL.pitch : scale * (ROOM.pitch + (next.some(room => room.sign) ? SIGN.pitch : 0))
    const high = Math.max(...row.map(({ bottom }) => bottom))
    row = next.map(room => room.isHall ? hallOf(room.nodes[0], room.stairs, room.x, room.width, base)
      : furnish(room, base + scale * ROOM.dip * disorderAt(index) * (chanceOf(`dip ${room.nodes[0].key}`) - 0.5)))
    const low = Math.min(...row.map(({ top }) => top))
    row = row.map(room => ({ ...room, row: index, stairs: landings(room).map(({ from, to, width }) => ({ width, path: flight(from, to, high, low) })) }))
    rooms.push(...row)
  }
  const places = new Map(rooms.flatMap(room => room.nodes.flatMap(({ members }) => members.map(({ key }) => [key, room]))))
  return { width, height: Math.max(...rooms.map(({ foot }) => foot)) + BOTTOM, rooms, placeOf: key => places.get(key) }

  // Where the stairs to a room arrive, side by side.
  function landings({ stairs, x, top, width: wide }) {
    const widths = stairs.map(stair => Math.min(STAIR, stair.width, wide))
    const most = Math.max(...widths)
    const apart = Math.min(most + 2, (wide - most) / Math.max(1, stairs.length - 1))
    return stairs.map((from, i) => ({ from: { x: from.x, y: from.y }, to: { x: x + (i - (stairs.length - 1) / 2) * apart, y: top }, width: widths[i] }))
  }

  // A hall whose doors are as far apart as there is behind them.
  function hallOf(node, stairs, x, wide, foot) {
    const found = new Map(node.kids.map(kid => [kid.key, kid]))
    const list = node.doors.filter(({ key, isOpen }) => !isOpen || found.has(key))
    const shut = list.filter(({ isOpen }) => !isOpen).length
    const each = shut && (found.size ? Math.min(DOOR.shut, DOOR.share * wide / shut) : Math.min(DOOR.alone, wide / shut))
    const shares = sum([...found.values()], ({ size }) => Math.sqrt(size))
    let at = x - (found.size ? wide : each * shut) / 2
    const doors = list.map(({ key, isOpen, isRefuted }) => {
      const kid = isOpen && found.get(key)
      const span = kid ? (wide - each * shut) * Math.sqrt(kid.size) / shares : each
      at += span
      return { x: at - span / 2, span, width: kid ? Math.min(DOOR.widest, span * 0.8) : each * 0.72, nodes: kid ? [kid] : [], isRefuted, isOnWay: !!kid && isOnWay(kid) }
    })
    return { nodes: [node], row: 0, depth: node.depth, scale: 1, x, width: wide, top: foot - HALL.wall, foot, bottom: foot + HALL.floor, sign: signOf(node), isOnWay: isOnWay(node), isHall: true, doors, stairs }
  }

  function roomOf({ node, from }, scale) {
    return { nodes: [node], depth: node.depth, scale, stairs: [from], sign: scale < LEGIBLE ? null : signOf(node), isOnWay: isOnWay(node), most: Infinity }
  }

  // Below the first hall, whatever has the space for it is a hall too, right below its door.
  function firstRow(stairs) {
    return rowOf(stairs.map(stair => {
      const { node, from } = stair
      const wide = Math.min(from.span - 3, HALL.margin + HALL.perDoor * node.doors.length)
      return from.span < HALL.least ? roomOf(stair, 1) : { nodes: [node], stairs: [from], sign: signOf(node), isHall: true, width: wide }
    }))
  }

  function countOf({ nodes, most }) { return Math.min(most, sum(nodes, ({ kids }) => kids.length)) }

  function sizeOf(room) {
    if (room.isHall) return room.width
    const named = room.sign ? widthOf(room.sign, SIGN.size) + SIGN.pad : 0
    return Math.max(ROOM.least, named, countOf(room) * DOOR.room + 4)
  }

  // Makes rooms fit side by side, and places them near the ends of their stairs.
  function rowOf(given, disorder = 0) {
    let row = given
    const space = width - 2 * MARGIN
    const isTooWide = () => sum(row, room => sizeOf(room) + GAP.least) > space
    const isPlain = room => !room.sign && !room.isHall
    while (isTooWide()) {
      let best = null
      row.forEach((b, i) => {
        const a = row[i - 1]
        if (!a || !isPlain(a) || !isPlain(b)) return
        const cost = countOf(a) + countOf(b) + (a.stairs.at(-1).x === b.stairs[0].x ? 0 : 6) + (a.isOnWay || b.isOnWay ? 50 : 0)
        if (cost < (best?.cost ?? Infinity)) best = { i, cost }
      })
      const widest = row.filter(room => isPlain(room) && countOf(room) > 1).reduce((a, b) => (countOf(b) > countOf(a ?? { nodes: [], most: 0 }) ? b : a), null)
      if (best && (best.cost < 6 || !widest)) {
        const [a, b] = [row[best.i - 1], row[best.i]]
        const stairs = [...a.stairs, ...b.stairs.filter(({ x }) => x !== a.stairs.at(-1).x)]
        const both = { ...a, nodes: [...a.nodes, ...b.nodes], stairs, isOnWay: a.isOnWay || b.isOnWay, most: a.most + b.most }
        row = row.toSpliced(best.i - 1, 2, both)
      } else if (widest) row = row.map(room => (room === widest ? { ...room, most: countOf(room) - 1 } : room))
      else {
        const signed = row.filter(room => room.sign && !room.isHall)
        if (!signed.length) break
        const least = signed.reduce((a, b) => (b.nodes[0].size < a.nodes[0].size ? b : a))
        row = row.map(room => (room === least ? { ...room, sign: null } : room))
      }
    }
    const sizes = row.map(sizeOf)
    const spare = Math.max(0, space - sum(sizes, size => size)) / row.length
    const gap = Math.max(0, Math.min(GAP.most, spare * 0.6))
    // Rooms that are out of place are to either side of their stairs, where there is space.
    const wanted = row.map(({ stairs, nodes }) => {
      const aside = disorder * (chanceOf(`turn ${nodes[0].key}`) - 0.5) * Math.min(50, 3 * spare)
      return sum(stairs, ({ x }) => x) / stairs.length + aside
    })
    const gaps = sizes.slice(1).map((size, i) => (size + sizes[i]) / 2 + gap)
    const xs = arrange(wanted, gaps, MARGIN + sizes[0] / 2, width - MARGIN - sizes.at(-1) / 2)
    return row.map((room, i) => ({ ...room, x: xs[i], width: sizes[i] }))
  }

  function furnish(room, foot) {
    const kids = room.nodes.flatMap(node => node.kids)
    const count = Math.min(kids.length, countOf(room))
    const groups = Array.from({ length: count }, () => [])
    kids.forEach((kid, i) => groups[Math.floor(i * count / kids.length)].push(kid))
    const doors = groups.map((nodes, i) => ({
      x: room.x + (i - (count - 1) / 2) * DOOR.room, width: 4, nodes, isOnWay: nodes.some(isOnWay),
    }))
    return { ...room, foot, bottom: foot + room.scale * ROOM.floor, top: foot - room.scale * (ROOM.wall + (room.sign ? SIGN.height : 0)), doors }
  }
}

// The layout of a castle in a picture of a given `height`, as { zoom, ...layout }. It is drawn `zoom` times as large as
// it is laid out, which is less than 1 where the castle has no space at full size.
export function fitWarren(nodes, { width, height, ...options }) {
  const natural = layoutWarren(nodes, { ...options, width })
  if (natural.height <= height) return { zoom: 1, ...natural }
  for (let zoom = 1; ;) {
    const tallest = Math.min(TALLEST, Math.max(LEAST, height / zoom))
    const layout = layoutWarren(nodes, { ...options, width: width / zoom, tallest })
    if (layout.height * zoom <= height + 1e-6) return { zoom, ...layout }
    zoom = Math.min(zoom * 0.98, height / layout.height)
  }
}
