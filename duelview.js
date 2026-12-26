import { winPercent } from './book.js'
import { captions } from './voice.js'
import { evalFor } from './wording.js'

const MARGIN = { top: 16, bottom: 8, side: 16 }
// The least range of expected score (percent) that is shown.
const RANGE = 24

// Draws how many of the `moves` that prove a refutation have been held.
export function drawHeld(element, { held, moves }) {
  const text = captions.held(held, moves)
  const [label, count] = text.split(': ')
  element.setAttribute('aria-label', text)
  element.innerHTML = [
    `<span>${label}</span><b>${count}</b>`,
    ...Array.from({ length: moves }, (_, i) => `<i${i < held ? ' class="held"' : ''}></i>`),
  ].join('')
}

// Draws how a refutation goes: the eval `before` the mistake, after it, and after every move
// since, with White's side up, and the limit that the refuting `side` must hold for `moves` moves.
export function drawDuel(svg, { side, before, evals, hold, moves }) {
  const { width, height } = svg.getBoundingClientRect()
  const up = side === 'w'
  const score = cp => winPercent(up ? cp : -cp)
  const shown = [before, ...evals]
  const scores = shown.map(score)
  const limit = score(hold)
  const [low, high] = [Math.min(...scores, limit), Math.max(...scores, limit)]
  const spare = Math.max(4, (RANGE - (high - low)) / 2)
  const y = s => MARGIN.top + (height - MARGIN.top - MARGIN.bottom) * (high + spare - s) / (high - low + 2 * spare)
  const x = i => MARGIN.side + (width - 2 * MARGIN.side) * i / (2 * moves + 1)
  const points = scores.map((s, i) => [x(i).toFixed(1), y(s).toFixed(1)])
  const floor = y(limit)
  const steps = Array.from({ length: moves }, (_, i) => x(2 * i + 2))
  const pathOf = points => `M${points.map(p => p.join(' ')).join('L')}`
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
  svg.innerHTML = [
    `<rect class="lost" x="0" y="${up ? floor : 0}" width="${width}" height="${up ? height - floor : floor}"/>`,
    ...steps.map((at, i) => `<path class="step${2 * i + 1 < evals.length ? ' held' : ''}" d="M${at} ${floor - 4}V${floor + 4}"/>`),
    `<path class="limit" d="M0 ${floor}H${width}"/>`,
    `<text class="limit" x="${width - 4}" y="${floor + (up ? 13 : -5)}" text-anchor="end">limit ${evalFor(side, hold)}</text>`,
    `<path class="loss" d="${pathOf(points.slice(0, 2))}"/>`,
    `<path class="evals" d="${pathOf(points.slice(1))}"/>`,
    ...points.map(([px, py], i) => `<circle class="${i && i % 2 === 0 ? 'mine' : 'theirs'}" cx="${px}" cy="${py}" r="${i === points.length - 1 ? 4.5 : 2.5}"/>`),
    ...points.map(([px, py], i) => `<text x="${px}" y="${up === i > 0 ? py - 8 : Number(py) + 16}" text-anchor="middle">${evalFor(side, shown[i])}</text>`),
  ].join('')
}
