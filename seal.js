import { BRILLIANT, GOOD, GREAT } from './merit.js'

// How wide a seal is, in squares.
export const SIZE = 0.46
const KINDS = { [GOOD]: 'good', [GREAT]: 'great', [BRILLIANT]: 'brilliant' }
const SIGNS = {
  book: '<path class="solid" d="M11.3 8C9.4 6.8 7 6.5 4.6 6.9v9.6c2.4-.4 4.8-.1 6.7 1.1zM12.7 8c1.9-1.2 4.3-1.5 6.7-1.1v9.6c-2.4-.4-4.8-.1-6.7 1.1z"/>',
  good: '<path class="line" d="M7 12.6l3.4 3.4L17 8.8"/>',
  great: '<path class="line" d="M4.6 12.8l3.2 3.2 6-6.6M10.8 15.2l.8.8 7.6-8.2"/>',
  best: '<path class="solid" d="M12 5.2l2.1 4.5 4.9.6-3.6 3.4.9 4.9-4.3-2.4-4.3 2.4.9-4.9L5 10.3l4.9-.6z"/>',
  brilliant: '<path class="solid" d="M8 6.8h8l3.2 4L12 18.8 4.8 10.8z"/><path class="facet" d="M4.8 10.8h14.4M8 6.8l1.6 4L12 18.8l2.4-8 1.6-4M9.6 10.8L12 6.8l2.4 4"/>',
}

// The seal on a move, as { square, kind, isPaid }, or null if there is nothing to tell. A book move
// (`isTheory`) is marked as one, and any other by its merit, if that is known. A move with merit that `isBest` is
// marked as that, unless it is brilliant.
export function sealFor(uci, { merits, isBest = false, earned, isTheory = false }) {
  const merit = merits?.[uci]
  const kind = isTheory ? 'book' : merit && merit < BRILLIANT && isBest ? 'best' : KINDS[merit]
  return kind ? { square: uci.slice(2, 4), kind, isPaid: !!earned?.count } : null
}

// The middle of a seal in squares from the upper left of the board, as `side` sees it. It is on the upper right corner of
// its square, or as near as it gets without leaving the board.
export function placeOfSeal(square, side) {
  const [file, rank] = [square.charCodeAt(0) - 97, Number(square[1]) - 1]
  const corner = side === 'w' ? { x: file + 1, y: 7 - rank } : { x: 8 - file, y: rank }
  const within = at => Math.min(8 - SIZE / 2, Math.max(SIZE / 2, at))
  return { x: within(corner.x - SIZE / 4), y: within(corner.y + SIZE / 4) }
}

// Shows a seal on an element that covers the board, or none. It is stamped once, however often it is shown.
const shown = new WeakMap()
export function drawSeal(element, seal, side) {
  if (seal !== shown.get(element)) {
    shown.set(element, seal)
    element.innerHTML = seal ? `<svg class="${seal.kind}${seal.isPaid ? '' : ' dull'}" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11"/>${SIGNS[seal.kind]}</svg>` : ''
  }
  if (!seal) return
  const { x, y } = placeOfSeal(seal.square, side)
  const percent = squares => `${squares * 12.5}%`
  Object.assign(element.firstElementChild.style, { left: percent(x - SIZE / 2), top: percent(y - SIZE / 2), width: percent(SIZE) })
}
