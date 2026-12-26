// A camera is the { x, y, width, height } of the world that fills a panel.

// The camera that puts a box in the middle of the `focus` of a panel, which is a part
// of it, and makes it take up `share` of that.
export function frame(box, panel, focus, share) {
  const scale = share * Math.min(focus.width / box.width, focus.height / box.height)
  return {
    x: box.x + box.width / 2 - (focus.x + focus.width / 2) / scale,
    y: box.y + box.height / 2 - (focus.y + focus.height / 2) / scale,
    width: panel.width / scale, height: panel.height / scale,
  }
}

// The camera shifted so that it does not look past the left and right sides of a world.
export function withinSides(camera, world) {
  const spare = world.width - camera.width
  const x = spare < 0 ? world.x + spare / 2 : Math.min(world.x + spare, Math.max(world.x, camera.x))
  return { ...camera, x }
}

// Where a box of the world appears on the panel.
export function project(box, camera, panel) {
  const scale = panel.width / camera.width
  return {
    x: (box.x - camera.x) * scale, y: (box.y - camera.y) * scale, width: box.width * scale, height: box.height * scale,
  }
}

// The camera a fraction `t` of the way from one to another, zooming at a steady rate.
export function between(a, b, t) {
  if (t <= 0) return a
  if (t >= 1) return b
  const zoom = b.width / a.width
  const width = a.width * zoom ** t
  // Zooming keeps one point still, so the way covered follows the change in size.
  const part = Math.abs(zoom - 1) < 1e-6 ? t : (width - a.width) / (b.width - a.width)
  const mix = (from, to) => from + (to - from) * part
  return { x: mix(a.x, b.x), y: mix(a.y, b.y), width, height: mix(a.height, b.height) }
}
