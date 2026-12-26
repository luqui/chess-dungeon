import { around, boxIn } from './atlas.js'
import { between } from './camera.js'

const clamp = t => Math.min(1, Math.max(0, t))
const ease = t => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2)

// A journey is a view for every time, `at(t)`. From the time `until`, it is `target`.
// `scope` is a wing around everything that it passes through.
export const stay = view => ({ target: view, until: -Infinity, scope: view.wing, at: () => view })

// Leaves a journey for another target. The old one goes on beneath the new one, which
// takes over gradually, so that the view neither jumps nor stops.
export function headFor(journey, target, now, duration) {
  const old = now >= journey.until ? stay(journey.target) : journey
  const known = new Set(around(old.scope))
  const scope = around(target.wing).find(wing => known.has(wing))
  const end = boxIn(target, scope)
  const at = t => t >= now + duration ? target
    : { wing: scope, box: between(boxIn(old.at(t), scope), end, ease(clamp((t - now) / duration))) }
  return { target, until: now + duration, scope, at }
}
