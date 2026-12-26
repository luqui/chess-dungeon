export const percent = fraction => `${Math.floor(100 * fraction + 1e-6)}%`
export const rooms = n => `${n} room${n === 1 ? '' : 's'}`
const goalOf = goal => `${Math.round(100 * goal)}%`

// Shows the level, its clearance, and the trainee's health.
export function drawDungeon(element, { level, goal, health, fullHealth, cleared }) {
  const part = id => element.querySelector(id)
  element.style.setProperty('--hue', level.hue)
  part('#level').innerHTML = `<b>${level.name}</b> level ${level.number} &middot; ${level.rating}`
  part('#clearance').setAttribute('aria-label', `${percent(cleared)} of the level cleared, goal ${goalOf(goal)}`)
  part('#clearance').style.setProperty('--cleared', cleared)
  part('#clearance').style.setProperty('--goal', goal)
  part('#health').setAttribute('aria-label', `${health} of ${fullHealth} health`)
  part('#health').style.setProperty('--health', health / fullHealth)
  part('#health').classList.toggle('low', health <= 0.35 * fullHealth)
  part('#health').textContent = health
}

// What a trip came to, as { figure, reason, summary }. `lesson` is about its last move.
export function describeTrip({ result, via, banked, lost, cleared, rose }, { level, goal, lesson }) {
  if (result === 'died') {
    const cause = lesson ? ` ${lesson.better.san} was better than ${lesson.played.san}.` : ' That is checkmate.'
    return {
      figure: lost ? `\u2212${lost}` : '0', reason: `You are out of health.${cause}`,
      summary: lost ? `You lose the ${rooms(lost)} of this trip.` : 'You had no new rooms to lose.',
    }
  }
  const place = level.name.replace(/^The/, 'the')
  return {
    figure: `+${banked}`,
    reason: via === 'portal' ? 'The portal takes you back to town.' : 'You walk back into town.',
    summary: `${rooms(banked)} brought home. ` +
      (rose ? `You reach level ${level.number}, ${place}.` : `${percent(cleared)} of the level cleared, goal ${goalOf(goal)}.`),
  }
}
