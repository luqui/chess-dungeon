// A view shows a nest of boxes, by where each { x, y, width, height } lies on the
// panel. The place of a box is where it lies in the one around it, in fractions of its size.

// Where a box lies on the panel, from where the one around it does.
export const inside = (outer, place) => ({
  x: outer.x + place.x * outer.width, y: outer.y + place.y * outer.height,
  width: place.width * outer.width, height: place.height * outer.height,
})

// Where the box around it lies, from where a box does.
export function outside(inner, place) {
  const [width, height] = [inner.width / place.width, inner.height / place.height]
  return { x: inner.x - place.x * width, y: inner.y - place.y * height, width, height }
}

// A box of some shape in the middle of the `focus` of a panel, taking up `share` of it.
export function frame(shape, focus, share) {
  const height = share * Math.min(focus.width / shape, focus.height)
  const width = shape * height
  return { x: focus.x + (focus.width - width) / 2, y: focus.y + (focus.height - height) / 2, width, height }
}

// How far to shift a view so that the panel does not look past the left and right sides
// of the world, unless it sees all of it.
export function sideways(world, panel) {
  const spare = world.width - panel.width
  if (spare < 0) return -spare / 2 - world.x
  return Math.min(0, Math.max(-spare, world.x)) - world.x
}

// The view a fraction `t` of the way from one to another, by where the same box
// lies in both. It zooms at a steady rate.
export function between(a, b, t) {
  if (t <= 0) return a
  if (t >= 1) return b
  const zoom = b.width / a.width
  const scale = zoom ** t
  // One point stays still, so the way covered follows the change in size.
  const part = Math.abs(zoom - 1) < 1e-6 ? t : (1 / scale - 1) / (1 / zoom - 1)
  const mix = (from, to) => (from + (to / zoom - from) * part) * scale
  return { x: mix(a.x, b.x), y: mix(a.y, b.y), width: a.width * scale, height: a.height * scale }
}
