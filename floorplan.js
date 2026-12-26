import { squarify } from './squarify.js'

// The ground that a room takes up on average, until the dungeon fills its panel.
export const ROOM_AREA = 750
const PROPORTIONS = 1.6

// The part of a panel that a dungeon with some number of rooms has spread to.
export function footprint(rooms, { x, y, width, height }) {
  const area = Math.min(rooms * ROOM_AREA, width * height)
  const tall = Math.min(height, Math.max(area / width, Math.sqrt(area / PROPORTIONS)))
  const wide = area / tall
  return { x: x + (width - wide) / 2, y: y + (height - tall) / 2, width: wide, height: tall }
}

// Outer walls are thicker, so that the first moves divide the plan most clearly.
const wallAt = depth => Math.max(0.35, 2.6 * 0.6 ** depth)

function inset({ x, y, width, height }, wall) {
  const [dx, dy] = [Math.min(wall, width / 4), Math.min(wall, height / 4)]
  return { x: x + dx, y: y + dy, width: width - 2 * dx, height: height - 2 * dy }
}

// Lays a plan of nested { share, rooms } out in a box, as nested { node, box, rooms }.
// Without walls, the area of every room is its share of the wing around it.
export function layoutPlan(node, box, wall = wallAt, depth = 0) {
  const boxes = squarify(node.rooms.map(r => r.share), box)
  // A wing with a single way on is no smaller for it.
  const divides = node.rooms.length > 1
  const rooms = node.rooms.map((room, i) =>
    layoutPlan(room, divides ? inset(boxes[i], wall(depth)) : boxes[i], wall, depth + (divides ? 1 : 0)))
  return { node, box, rooms }
}

// The deepest wing entered by a path of positions, which starts at the plan's own.
export function whereabouts(wing, [, ...path]) {
  const next = wing.rooms.find(r => r.node.key === path[0])
  return next ? whereabouts(next, path) : wing
}

export const finalRooms = wing => (wing.rooms.length ? wing.rooms.flatMap(finalRooms) : [wing])

// How the final rooms of one layout grew out of an earlier one, as { room, from, to,
// origin }: `to` is the smallest wing around the room that both have, `from` is its
// old box, and `origin` is the old wing itself.
export function movesBetween(before, after, inherited = null) {
  const shared = before ? { from: before.box, to: after.box, origin: before } : inherited
  if (!after.rooms.length) return [{ room: after, ...shared }]
  return after.rooms.flatMap(room =>
    movesBetween(before?.rooms.find(r => r.node.key === room.node.key), room, shared))
}

const isCleared = ({ node, rooms }) => !rooms.length && node.state === 'cleared'

// The final rooms that are cleared and were not part of a cleared room before.
export const newlyCleared = (before, after) =>
  movesBetween(before, after).filter(({ room, origin }) => isCleared(room) && !isCleared(origin)).map(({ room }) => room)
