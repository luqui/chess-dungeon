import { WINS_TO_DESCEND } from './dungeon.js'

// Torchlit stone near the surface, colder and stranger below.
const HUES = [38, 30, 20, 200, 212, 226, 12, 262, 285]

const TORCH = `<svg viewBox="0 0 24 32" aria-hidden="true">
  <path class="handle" d="M10 18h4l-1 13h-2z"/><path class="cup" d="M7 15h10l-2 5H9z"/>
  <path class="flame" d="M12 1c1 4 6 6 5 11-.4 2-2 3-5 3s-4.6-1-5-3c-.5-3 2-4 2-6 1 1 1.5 1.5 2 3 1-2 1.5-5 1-8z"/>
</svg>`
const GUARD = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l8 3v6c0 5-3 9-8 11-5-2-8-6-8-11V5z"/></svg>'

// Shows the floor, the way to the stairs, and the torch, which needs `dark` more
// moves to light.
export function drawDungeon(element, { floor, wins, guard }, dark) {
  document.body.style.setProperty('--depth', floor.number)
  document.body.style.setProperty('--hue', HUES[floor.number - 1])
  element.querySelector('#floor').innerHTML = `<b>${floor.name}</b> floor ${floor.number} &middot; ${floor.rating}`
  const stairs = element.querySelector('#stairs')
  stairs.innerHTML = guard ? GUARD : Array.from({ length: WINS_TO_DESCEND }, (_, i) => `<i class="${i < wins ? 'won' : ''}"></i>`).join('')
  stairs.setAttribute('aria-label', guard ? 'A guard blocks the stairs' : `${wins} of ${WINS_TO_DESCEND} wins to the stairs`)
  const torch = element.querySelector('#torch')
  if (!torch.firstChild) torch.innerHTML = `${TORCH}<span></span>`
  torch.classList.toggle('lit', !dark)
  torch.lastChild.textContent = dark || ''
  torch.setAttribute('aria-label', dark ? `The torch lights in ${dark} moves` : 'The torch is lit')
}

export function describe(event, { floor, wins, guard }) {
  switch (event) {
    case 'won': return `${wins} of ${WINS_TO_DESCEND} wins to the stairs.`
    case 'descended': return `The stairs open to the ${floor.name}.${guard ? ' A guard is waiting.' : ''}`
    case 'cleared': return 'You have cleared the whole dungeon.'
    case 'fell': return `You fall to the ${floor.name}. A guard blocks the way back.`
    case 'stayed': return 'A guard blocks the stairs.'
    case 'drawn': return 'Nothing gained, nothing lost.'
  }
}
