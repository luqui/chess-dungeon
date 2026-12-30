import { winPercent } from './book.js'
import { captions } from './voice.js'
import { evalFor } from './wording.js'

const heightOf = cp => winPercent(cp) / 100

// How a refutation goes, as { gift, line, slots }: what the mistake gave to the refuting side, as the heights { from, to }, the height of
// what they must keep, and a slot for each of the `moves` that prove it. Heights are expected scores of that side, so that 0.5 is even.
// The evals are for that side too: `before` the mistake, and `evals` after it and after every move since.
//
// A slot is { state, height }. The `state` is
// - 'held' for a move that was made, or 'lost' if the edge `isSunk` by it
// - 'next' for the one to be made, and 'open' for those after it
// - 'spared' for one that is not needed, as the refutation is `done`
export function duelOf({ before, evals, hold, held, moves, done = false, isSunk = false }) {
  const slots = Array.from({ length: moves }, (_, i) => {
    if (i < held) return { state: isSunk && i === held - 1 ? 'lost' : 'held', height: heightOf(evals[2 * i + 2] ?? evals[2 * i + 1]) }
    return { state: done ? 'spared' : i === held && !isSunk ? 'next' : 'open', height: 0 }
  })
  return { gift: { from: heightOf(before), to: heightOf(evals[0]) }, line: heightOf(hold), slots }
}

// Shows how a refutation by a `side` goes on an element that has a `.gift` and `.slots`. The slots stay the same elements, so that their
// columns grow and shrink.
export function drawDuel(element, { side, ...duel }) {
  const { gift, line, slots } = duelOf(duel)
  const [given, row] = ['.gift', '.slots'].map(part => element.querySelector(part))
  while (row.children.length < slots.length) row.append(document.createElement('i'))
  const [from, to] = [duel.before, duel.evals[0]].map(cp => evalFor(side, cp))
  element.setAttribute('aria-label', captions.duel(from, to, duel.held, duel.moves))
  element.classList.toggle('done', !!duel.done)
  element.classList.toggle('white', side === 'w')
  for (const [name, value] of Object.entries({ from: gift.from, to: gift.to, line })) element.style.setProperty(`--${name}`, value)
  ;[from, to].forEach((text, i) => { given.children[i].textContent = text })
  slots.forEach(({ state, height }, i) => {
    row.children[i].className = state
    row.children[i].style.setProperty('--height', height)
  })
}
