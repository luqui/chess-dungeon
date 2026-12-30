import { winPercent } from './book.js'
import { captions } from './voice.js'
import { ownEval } from './wording.js'

const shareOf = cp => winPercent(cp) / 100

// How a refutation goes, on a bar that is filled as far as the expected score of the refuting side, so that 0.5 is even.
// Returns { from, now, mark, isOpening, count }: how far it was before the mistake and is now, how far it must stay, whether no move was
// made since the mistake, and the `count` of moves held, as a number and its noun. That is out of the `moves` that prove it, until it is `done`.
// The evals are for the refuting side too: `before` the mistake, and `evals` after it and after every move since.
export const duelOf = ({ before, evals, hold, held, moves, done = false }) =>
  ({ from: shareOf(before), now: shareOf(evals.at(-1)), mark: shareOf(hold), isOpening: !held, count: done ? [`${held}`, held === 1 ? ' move' : ' moves'] : [`${held}/${moves}`, ' moves'] })

// Shows how a refutation by a `side` goes on an element.
export function drawDuel(element, { side, ...duel }) {
  const { from, now, mark, isOpening, count } = duelOf(duel)
  const find = part => element.querySelector(part)
  const [here, limit] = [duel.evals.at(-1), duel.hold].map(ownEval)
  element.setAttribute('aria-label', captions.duel(here, limit, duel.held, duel.moves))
  for (const [name, is] of Object.entries({ white: side === 'w', opening: isOpening, done: !!duel.done, lost: !!duel.isSunk, level: Math.abs(now - 0.5) < 0.1 })) element.classList.toggle(name, is)
  for (const [name, share] of Object.entries({ from, now, mark })) element.style.setProperty(`--${name}`, `${100 * share}%`)
  find('.eval').textContent = here
  ;['.count', '.noun'].forEach((part, i) => { find(part).textContent = count[i] })
}
