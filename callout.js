import { clamp } from './blend.js'

// The least space around a card, and what is between it and its subject, which has the arrow.
export const MARGIN = 10
const GAP = 40
// How near the tip of an arrow comes to its subject, and to the edge of the view.
const NEAR = 4
const EDGE = 12

// Where a `card` goes in a `view`, both { width, height }, to tell of a `subject` with the sides of a DOMRect, or null.
// Returns { left, top, arrow }. The `arrow` is { x, y, turn }, with its tip at a place and its `turn` 'up', 'down',
// 'left' or 'right'. It is null if there is nothing to point at, or no space beside it.
export function placeCallout(subject, card, view) {
  const within = (at, size, most) => clamp(at, MARGIN, most - size - MARGIN)
  const alone = { left: (view.width - card.width) / 2, top: within(view.height * 0.9 - card.height, card.height, view.height), arrow: null }
  if (!subject) return alone
  const left = clamp(subject.left, 0, view.width)
  const right = clamp(subject.right, 0, view.width)
  const top = clamp(subject.top, 0, view.height)
  const bottom = clamp(subject.bottom, 0, view.height)
  const x = clamp((left + right) / 2, EDGE, view.width - EDGE)
  const y = clamp((top + bottom) / 2, EDGE, view.height - EDGE)
  const beside = { left: within(x - card.width / 2, card.width, view.width), top: within(y - card.height / 2, card.height, view.height) }
  const upright = [
    { room: top - card.height, left: beside.left, top: top - GAP - card.height, arrow: { x, y: top - NEAR, turn: 'down' } },
    { room: view.height - bottom - card.height, left: beside.left, top: bottom + GAP, arrow: { x, y: bottom + NEAR, turn: 'up' } },
  ]
  const across = [
    { room: left - card.width, left: left - GAP - card.width, top: beside.top, arrow: { x: left - NEAR, y, turn: 'right' } },
    { room: view.width - right - card.width, left: right + GAP, top: beside.top, arrow: { x: right + NEAR, y, turn: 'left' } },
  ]
  for (const sides of [upright, across]) {
    const { room, ...place } = sides[0].room > sides[1].room ? sides[0] : sides[1]
    if (room >= GAP + MARGIN) return place
  }
  return alone
}
