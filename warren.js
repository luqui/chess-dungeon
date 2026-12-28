import { START } from './book.js'
import { chanceOf } from './chance.js'

const MARGIN = 6
const HALL = { wall: 50, foot: 66, pitch: 80, dip: 16, least: 44, margin: 60, perDoor: 34 }
const ROOM = { wall: 19, pitch: 48, wave: 9, dip: 2, least: 8 }
export const SIGN = { height: 11, size: 11, hall: 15, pad: 7, pitch: 18 }
const DOOR = { widest: 24, room: 6, shut: 10, alone: 27, share: 0.34 }
const GAP = { least: 1.5, most: 7 }

const sum = (list, of) => list.reduce((total, item) => total + of(item), 0)
const short = name => name.replace(/ (Defense|Opening|Game|Attack)$/, '')

// All that was found of a castle, as the first hall of a tree. Each hall is there once, where the shortest way leads.
// A hall has its `key`, the `line` there, `parent`, `loot` as its door has, `depth`, `kids` by their doors from left to right, and `doors` as in castle.js.
export function explored(castle) {
  const root = { key: START, line: [], parent: null, depth: 0, isCleared: true }
  const nodes = new Map([[START, root]])
  for (const node of nodes.values()) {
    node.doors = castle.doors(node.line)
    node.kids = []
    for (const { uci, key, isOpen, san, isCleared, loot } of node.doors) {
      if (!isOpen || nodes.has(key)) continue
      const kid = { key, line: [...node.line, uci], san, isCleared, loot, parent: node, depth: node.depth + 1 }
      node.kids.push(kid)
      nodes.set(key, kid)
    }
  }
  return nodes
}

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
  for (const node of all) {
    node.size = 1
    node.family = nameOf(node.key)?.split(/[:,]/)[0] ?? node.parent?.family
  }
  for (const node of all.toReversed()) if (node.parent) node.parent.size += node.size
  const least = Math.max(3, all.length / 40)
  const halls = all.filter(node => node.parent && node.family && node.family !== node.parent.family && (node.size >= least || isOnWay(node)))
  const named = new Set()
  for (const node of halls.sort((a, b) => isOnWay(b) - isOnWay(a) || b.size - a.size)) {
    const name = short(node.family)
    if (!named.has(name)) signs.set(node, name)
    named.add(name)
  }
  return signs
}

// Where all the halls that were found are, when the whole castle is seen from afar. Deeper halls are lower. Moves are
// in the same order from left to right as their doors, so that no stairs cross.
//
// `nodes` are from explored(), `way` is the key of the hall to mark the way to, if any, `nameOf(key)` gives the name of
// an opening, and `widthOf(text, size)` the width of its sign. Returns { width, height, rooms, placeOf }.
// - A room is { nodes, depth, x, width, top, foot, sign, isOnWay, isHall, doors, stairs }. Small rooms next to each other
//   are one room where there is not enough space.
// - Its `doors` are { x, width, nodes, isOnWay }. A shut one has no `nodes`. In small rooms several halls may share a door.
// - Its `stairs` come down from { x, y, width }.
// - `placeOf(key)` is the room that a hall is part of.
export function layoutWarren(nodes, { width, way = null, nameOf, widthOf }) {
  const onWay = new Set()
  for (let node = nodes.get(way); node; node = node.parent) onWay.add(node)
  const isOnWay = node => onWay.has(node)
  const signs = signsOf(nodes, nameOf, isOnWay)
  const root = nodes.get(START)
  const rooms = [hallOf(root, { x: width / 2, y: 0, width: 34 }, width / 2, width - 2 * MARGIN, HALL.foot)]
  let [row, base] = [rooms, HALL.foot]
  for (let depth = 1; ; depth++) {
    const stairs = row.flatMap(({ doors, foot }) => doors.flatMap(door => door.nodes.map(node => ({ node, from: { x: door.x, y: foot, width: door.width, span: door.span } }))))
    if (!stairs.length) break
    const next = depth === 1 ? firstRow(stairs) : rowOf(stairs.map(roomOf))
    base += depth <= 2 ? HALL.pitch : ROOM.pitch + (next.some(room => room.sign) ? SIGN.pitch : 0)
    row = next.map(room => room.isHall ? hallOf(room.nodes[0], room.stairs[0], room.x, room.width, base + HALL.dip * chanceOf(`dip ${room.nodes[0].key}`))
      : furnish(room, base + ROOM.wave * Math.sin(room.x / 46 + depth * 1.7) + 2 * ROOM.dip * (chanceOf(`dip ${room.nodes[0].key}`) - 0.5)))
    rooms.push(...row)
  }
  const places = new Map(rooms.flatMap(room => room.nodes.map(node => [node.key, room])))
  return { width, height: Math.max(...rooms.map(({ foot }) => foot)) + 14, rooms, placeOf: key => places.get(key) }

  // A hall whose doors are as far apart as there is behind them.
  function hallOf(node, stair, x, wide, foot) {
    const found = new Map(node.kids.map(kid => [kid.key, kid]))
    const list = node.doors.filter(({ key, isOpen }) => !isOpen || found.has(key))
    const shut = list.filter(({ isOpen }) => !isOpen).length
    const each = shut && (found.size ? Math.min(DOOR.shut, DOOR.share * wide / shut) : Math.min(DOOR.alone, wide / shut))
    const shares = sum([...found.values()], ({ size }) => Math.sqrt(size))
    let at = x - (found.size ? wide : each * shut) / 2
    const doors = list.map(({ key, isOpen }) => {
      const kid = isOpen && found.get(key)
      const span = kid ? (wide - each * shut) * Math.sqrt(kid.size) / shares : each
      at += span
      return { x: at - span / 2, span, width: kid ? Math.min(DOOR.widest, span * 0.8) : each * 0.72, nodes: kid ? [kid] : [], isOnWay: !!kid && isOnWay(kid) }
    })
    return { nodes: [node], depth: node.depth, x, width: wide, top: foot - HALL.wall, foot, sign: signs.get(node) ?? null, isOnWay: isOnWay(node), isHall: true, doors, stairs: [stair] }
  }

  function roomOf({ node, from }) {
    return { nodes: [node], depth: node.depth, stairs: [from], sign: signs.get(node) ?? null, isOnWay: isOnWay(node), most: Infinity }
  }

  // Below the first hall, whatever has the space for it is a hall too, right below its door.
  function firstRow(stairs) {
    return rowOf(stairs.map(stair => {
      const { node, from } = stair
      const wide = Math.min(from.span - 3, HALL.margin + HALL.perDoor * node.doors.length)
      return from.span < HALL.least ? roomOf(stair) : { nodes: [node], stairs: [from], sign: signs.get(node) ?? null, isHall: true, width: wide }
    }))
  }

  function countOf({ nodes, most }) { return Math.min(most, sum(nodes, ({ kids }) => kids.length)) }

  function sizeOf(room) {
    if (room.isHall) return room.width
    const named = room.sign ? widthOf(room.sign, SIGN.size) + SIGN.pad : 0
    return Math.max(ROOM.least, named, countOf(room) * DOOR.room + 4)
  }

  // Makes rooms fit side by side, and places them near the ends of their stairs.
  function rowOf(given) {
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
    // Stairs turn to either side, where there is space.
    const wanted = row.map(({ stairs, nodes, isHall }) => {
      const turn = isHall ? 0 : (chanceOf(`turn ${nodes[0].key}`) - 0.5) * Math.min(50, 3 * spare)
      return sum(stairs, ({ x }) => x) / stairs.length + turn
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
    return { ...room, foot, top: foot - ROOM.wall - (room.sign ? SIGN.height : 0), doors }
  }
}
