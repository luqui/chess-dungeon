import { squarify } from './squarify.js'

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
