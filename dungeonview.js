const TORCH = `<svg viewBox="0 0 24 32" aria-hidden="true">
  <path class="handle" d="M10 18h4l-1 13h-2z"/><path class="cup" d="M7 15h10l-2 5H9z"/>
  <path class="flame" d="M12 1c1 4 6 6 5 11-.4 2-2 3-5 3s-4.6-1-5-3c-.5-3 2-4 2-6 1 1 1.5 1.5 2 3 1-2 1.5-5 1-8z"/>
</svg>`
const KING = '&#9818;&#xFE0E;'

export const percent = fraction => `${Math.floor(100 * fraction + 1e-6)}%`
const goalOf = goal => `${Math.round(100 * goal)}%`

export const describeClearance = (cleared, goal) => `${percent(cleared)} cleared, goal ${goalOf(goal)}`

// Shows the level, its clearance, the lives left, and the torch, which needs `dark`
// more moves to light.
export function drawDungeon(element, { level, goal, lives, maxLives, cleared, dark }) {
  const part = id => element.querySelector(id)
  element.style.setProperty('--hue', level.hue)
  part('#level').innerHTML = `<b>${level.name}</b> level ${level.number} &middot; ${level.rating}`
  part('#lives').innerHTML = `${KING.repeat(lives)}<i>${KING.repeat(maxLives - lives)}</i>`
  part('#lives').setAttribute('aria-label', `${lives} of ${maxLives} lives`)
  part('#clearance').setAttribute('aria-label', describeClearance(cleared, goal))
  part('#clearance').style.setProperty('--cleared', cleared)
  part('#clearance').style.setProperty('--goal', goal)
  const torch = part('#torch')
  if (!torch.firstChild) torch.innerHTML = `${TORCH}<span></span>`
  torch.classList.toggle('lit', !dark)
  torch.lastChild.textContent = dark || ''
  torch.setAttribute('aria-label', dark ? `The torch lights in ${dark} moves` : 'The torch is lit')
}

// What a result did in the dungeon.
export function describeResult({ event, cleared, regained }, { level, goal, lives }) {
  const place = level.name.replace(/^The/, 'the')
  switch (event) {
    case 'won': return `${regained ? 'You win back a life. ' : ''}${percent(cleared)} cleared of ${goalOf(goal)}.`
    case 'rose': return `${percent(cleared)} cleared. You reach level ${level.number}, ${place}.`
    case 'lost': return `You lose a life. ${lives} left.`
    case 'fell': return `Out of lives. Level ${level.number} again, and ${goalOf(goal)} to clear.`
    case 'drawn': return 'Nothing gained, nothing lost.'
  }
}
