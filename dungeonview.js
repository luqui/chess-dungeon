import { other } from './book.js'
import { evalFor, percent, plural } from './wording.js'

export const rooms = n => plural(n, 'room')
const goalOf = goal => `${Math.round(100 * goal)}%`

// Shows the level, its clearance, and how many rooms the trainee would lose by dying.
export function drawDungeon(element, { level, goal, carried, cleared }) {
  const part = id => element.querySelector(id)
  element.style.setProperty('--hue', level.hue)
  part('#level').innerHTML = `<b>${level.name}</b> level ${level.number} &middot; ${level.rating}`
  part('#clearance').setAttribute('aria-label', `${percent(cleared)} of the level cleared, goal ${goalOf(goal)}`)
  part('#clearance').style.setProperty('--cleared', cleared)
  part('#clearance').style.setProperty('--goal', goal)
  part('#stake').textContent = carried ? `${rooms(carried)} at stake` : ''
}

// What a trip as `color` came to, as { figure, reason, summary }. `lesson` is about its
// last move, by the side that refutes.
export function describeTrip({ result, via, cp, banked, lost, cleared, rose }, { level, goal, score, color, lesson }) {
  if (result === 'died') {
    const cause = lesson
      ? `${lesson.played.san} leaves ${evalFor(other(color), lesson.played.cp)}, and ${lesson.better.san} was ${evalFor(other(color), lesson.better.cp)}.`
      : 'The game is over.'
    return {
      figure: lost ? `\u2212${lost}` : '0', reason: `You die. ${cause}`,
      summary: lost ? `You lose the ${rooms(lost)} of this run.` : 'You had no new rooms to lose.',
    }
  }
  const place = level.name.replace(/^The/, 'the')
  return {
    figure: `+${banked}`,
    reason: via === 'portal' ? `You take the portal to town, with a stable ${evalFor(color, cp)}.` : 'You walk back into town.',
    summary: `${banked ? `${plural(banked, 'new room')} brought home` : 'No new rooms'}, ${score} in all. ` +
      (rose ? `You reach level ${level.number}, ${place}.` : `${percent(cleared)} of the level cleared, goal ${goalOf(goal)}.`),
  }
}
