// The multiplier of what moves earn, as a number of points. Every STEP of them raise it by one, up to
// MOST. A mistake takes it back to the start of the one that is DROP lower.
export const STEP = 4
export const MOST = 8
const DROP = 2
const FULL = STEP * (MOST - 1)

export const multiplierOf = points => 1 + Math.floor(points / STEP)
export const raised = (points, by) => Math.min(FULL, points + by)
export const dropped = points => STEP * Math.max(0, multiplierOf(points) - 1 - DROP)
// How many points of a STEP there are towards the next multiplier. The last one is full.
export const towardNext = points => (points === FULL ? STEP : points % STEP)
