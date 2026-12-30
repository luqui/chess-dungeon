import { placeCallout } from './callout.js'

const inView = element => (element?.getClientRects().length ? element.getBoundingClientRect() : null)
const find = selector => () => inView(document.querySelector(selector))

// Where on the page the matter of each hint is, or null if it is out of sight. The `trip` is the one that it came up on.
export const SUBJECTS = {
  elos: find('#stake .pile'),
  ambush: ({ trip }) => find(`#board .square[data-square="${trip.history.at(-1).uci.slice(2, 4)}"]`)(),
  threat: ({ hallsView }) => hallsView.wayBack,
  heart: find('#hearts'),
  battle: find('#duel'),
  multiplier: find('#combo'),
  stumble: find('#combo'),
  portal: find('#portal'),
  lantern: find('#lamp'),
  death: ({ trip }) => find(`.gate[data-color="${trip.color}"] .note`)(),
  grave: ({ hallsView }) => hallsView.wayToLoot,
}

// Shows a hint on its dialog, with an arrow to what `subject()` finds. Resolves once it is read.
export async function showHint(dialog, text, subject) {
  const [card, arrow] = [dialog.querySelector('form'), dialog.querySelector('.pointer')]
  dialog.querySelector('p').textContent = text
  const settle = () => {
    const at = placeCallout(subject(), { width: card.offsetWidth, height: card.offsetHeight }, { width: innerWidth, height: innerHeight })
    Object.assign(card.style, { left: `${at.left}px`, top: `${at.top}px` })
    arrow.toggleAttribute('hidden', !at.arrow)
    if (!at.arrow) return
    arrow.dataset.turn = at.arrow.turn
    Object.assign(arrow.style, { left: `${at.arrow.x}px`, top: `${at.arrow.y}px` })
  }
  dialog.showModal()
  settle()
  // Whatever else lays itself out anew does so first.
  const again = () => requestAnimationFrame(settle)
  addEventListener('resize', again)
  await new Promise(resolve => dialog.addEventListener('close', resolve, { once: true }))
  removeEventListener('resize', again)
}
