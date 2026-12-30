// Things that fly from one point to another, in pixels of the window.

// How long one flies, how long it waits at least before that, and how far apart they set off, in ms.
export const FLIGHT_MS = 650
const WAIT_MS = 350
const APART_MS = 70
// All set off within this time, however many there are.
export const SPREAD_MS = 500
// How high the path rises over the straight one, as a share of its length.
const RISE = 0.18
const FRAMES = 24

// When each of `count` things sets off, in ms.
export const departures = count =>
  Array.from({ length: count }, (_, i) => WAIT_MS + i * Math.min(APART_MS, SPREAD_MS / count))

const eased = t => t * t * (3 - 2 * t)

// Where something is at a time from 0 to 1.
export function pathBetween(from, to) {
  const rise = RISE * Math.hypot(to.x - from.x, to.y - from.y)
  return time => {
    const way = eased(time)
    return {
      x: from.x + way * (to.x - from.x),
      y: from.y + way * (to.y - from.y) - 4 * rise * way * (1 - way),
    }
  }
}

// Flies an element over `sky`, which covers the window, and takes it away when it lands. Returns what calls the flight off.
export function fly(sky, element, { from, to, delay }, onLand) {
  const at = pathBetween(from, to)
  const frames = Array.from({ length: FRAMES + 1 }, (_, i) => {
    const { x, y } = at(i / FRAMES)
    return { transform: `translate(${x}px, ${y}px) translate(-50%, -50%)`, opacity: Math.min(1, (4 * i) / FRAMES) }
  })
  sky.append(element)
  const animation = element.animate(frames, { duration: FLIGHT_MS, delay, fill: 'both' })
  animation.onfinish = () => {
    element.remove()
    onLand()
  }
  return () => {
    animation.cancel()
    element.remove()
  }
}
