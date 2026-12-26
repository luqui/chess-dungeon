import { inside } from './camera.js'

// How far from a room a finger may land, in pixels.
const REACH = 12

const gap = (box, { x, y }) => Math.hypot(
  Math.max(box.x - x, 0, x - box.x - box.width), Math.max(box.y - y, 0, y - box.y - box.height))

function nearest(rooms, point) {
  const all = rooms.map(room => ({ ...room, gap: gap(room.box, point) }))
  return all.reduce((a, b) => (b.gap < a.gap ? b : a), { gap: Infinity })
}

// What pointing at the map means for a trainee who is in the wing `here`, which lies at
// `box`: one step towards that point. It is null, or one of these.
// - { back: true } leads out of the wing.
// - { uci, wing } leads into a room that the trainee knows, by the test `isKnown(wing)`.
// - { fog: true } is a place that they must find the way to themselves.
export function stepTowards(atlas, { wing: here, box }, point, isKnown) {
  if (gap(box, point) > 0) return here.parent ? { back: true } : null
  const rooms = atlas.open(here).map(wing => ({ wing, box: inside(box, wing.place) }))
  const target = nearest(rooms, point)
  if (target.gap > REACH) return null
  if (!target.wing.uncharted) return { uci: target.wing.uci, wing: target.wing }
  const known = (atlas.open(target.wing) ?? []).filter(isKnown).map(wing => ({ wing, box: inside(target.box, wing.place) }))
  const found = nearest(known, point)
  return found.gap <= REACH ? { uci: found.wing.uci, wing: found.wing } : { fog: true }
}
