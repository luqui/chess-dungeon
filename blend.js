export const clamp = (x, low, high) => Math.min(high, Math.max(low, x))
export const mix = (a, b, t) => a + (b - a) * t
// Goes from 0 to 1 as `t` does, but starts and ends slowly.
export const ease = t => t * t * (3 - 2 * t)
