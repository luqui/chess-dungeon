import { around, boxIn } from './atlas.js'
import { between } from './camera.js'

const clamp = t => Math.min(1, Math.max(0, t))
const mix = (a, b, t) => a + (b - a) * t
// The largest change in size that is travelled. Beyond it a zoom would be a blur, and
// numbers would be too coarse to tell where things are.
const FARTHEST = 1e6
const ease = t => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2)

// A journey is a view for every time, `at(t)`. From the time `until`, it is `target`.
// `scope` is a wing around everything that it passes through.
export const stay = view => ({ target: view, until: -Infinity, scope: view.wing, at: () => view })

// Leaves a journey for another target. The old one goes on beneath the new one, which
// takes over gradually, so that the view neither jumps nor stops. A target that is too far
// away is reached at once.
export function headFor(journey, target, now, duration) {
  const old = now >= journey.until ? stay(journey.target) : journey
  const zoom = boxIn(old.at(now), target.wing).width / target.box.width
  if (!(zoom < FARTHEST && zoom > 1 / FARTHEST)) return stay(target)
  const known = new Set(around(old.scope))
  const scope = around(target.wing).find(wing => known.has(wing))
  const end = boxIn(target, scope)
  const at = t => t >= now + duration ? target
    : { wing: scope, box: between(boxIn(old.at(t), scope), end, ease(clamp((t - now) / duration))) }
  return { target, until: now + duration, scope, at }
}

const SAMPLES = 60

// The views worth a picture of their own on the way of a journey from now on, for a panel:
// one that sees all that comes by, unless its start or its end does, one each time that the
// size has changed by a factor of `step`, and the end.
export function sights(journey, now, panel, step) {
  const views = Array.from({ length: SAMPLES + 1 }, (_, i) => journey.at(mix(now, journey.until, i / SAMPLES)))
  const seen = views.map(view => {
    const { x, y, width, height } = boxIn(view, journey.scope)
    return { left: -x / width, top: -y / height, right: (panel.width - x) / width, bottom: (panel.height - y) / height, width }
  })
  const all = {
    left: Math.min(...seen.map(s => s.left)), right: Math.max(...seen.map(s => s.right)),
    top: Math.min(...seen.map(s => s.top)), bottom: Math.max(...seen.map(s => s.bottom)),
  }
  const [across, down] = [all.right - all.left, all.bottom - all.top]
  const covers = s => seen.every(v => {
    const [x, y] = [0.03 * (v.right - v.left), 0.03 * (v.bottom - v.top)]
    return s.left < v.left + x && s.right > v.right - x && s.top < v.top + y && s.bottom > v.bottom - y
  })
  const chosen = []
  if (!covers(seen[0]) && !covers(seen.at(-1))) {
    const { width, height } = boxIn(views[0], journey.scope)
    const zoom = Math.min(panel.width / (across * width), panel.height / (down * height))
    const box = { width: width * zoom, height: height * zoom }
    chosen.push({ wing: journey.scope, box: { x: -all.left * box.width, y: -all.top * box.height, ...box } })
  }
  let last = seen[0].width
  const ratio = (a, b) => Math.max(a / b, b / a)
  views.forEach((view, i) => {
    if (ratio(seen[i].width, last) < step || ratio(seen[i].width, seen.at(-1).width) < 2) return
    chosen.push(view)
    last = seen[i].width
  })
  return [...chosen, journey.target]
}
