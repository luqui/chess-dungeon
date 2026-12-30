// Things that fly from one point to another, in pixels of the window.

// How long one flies, how long it waits at least before that, and how far apart they set off, in ms.
export const FLIGHT_MS = 650
const WAIT_MS = 350
const APART_MS = 70
// All set off within this time, however many there are.
export const SPREAD_MS = 500

// When each of `count` things sets off, in ms.
export const departures = count =>
  Array.from({ length: count }, (_, i) => WAIT_MS + i * Math.min(APART_MS, SPREAD_MS / count))

// Flies an element straight and evenly over `sky`, which covers the window, and takes it away when it lands.
// Returns what calls the flight off.
export function fly(sky, element, { from, to, delay }, onLand) {
  const at = ({ x, y }) => `translate(${x}px, ${y}px) translate(-50%, -50%)`
  const frames = [{ transform: at(from), opacity: 0 }, { opacity: 1, offset: 0.15 }, { transform: at(to), opacity: 1 }]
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
