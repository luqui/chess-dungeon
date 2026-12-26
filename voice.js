import { boardAt } from './book.js'
import { evalFor, limitFor, percent, plural, colorName } from './wording.js'

// Everything that the game says. A `title` names the state of play. A `detail` gives the
// facts of it, or what to do. A `note` is about the last move. Evals are White's.

const drop = (color, from, to) => `${evalFor(color, from)} to ${evalFor(color, to)}`
const RECORD = 'Best run yet'
const roomsOf = n => plural(n, 'room')

// Where a game stands, or null while that is not known yet.
export function standing(game, isDungeon) {
  const { color, side, recovery, review, refuted, footing, free, history } = game
  if (recovery?.done) {
    const { san, held, evals } = recovery
    return { title: 'Refuted', tone: 'good', detail: `${san} was a mistake. After ${plural(held, 'move')} it is still ${evalFor(side, evals.at(-1))}.` }
  }
  if (recovery) {
    const { san, best, cp, hold, held } = recovery
    const cause = held ? '' : `It took you from ${drop(color, best, cp)}. `
    return { title: `Refute ${san}`, tone: 'bad', detail: `${cause}Play ${colorName(side)} and stay ${limitFor(side, hold)}.` }
  }
  if (review) {
    const { moves, highCp, cp } = review
    return { title: 'Slide', tone: 'bad', detail: `From ${drop(color, highCp, cp)} in ${plural(moves.length, 'move')}. Improve one of them.` }
  }
  if (refuted) return { title: 'Try again', tone: '', detail: `Find a better move than ${refuted.san}.` }
  if (!isDungeon) return { title: 'Practice', tone: '', detail: `You play ${colorName(color)}.` }
  if (!history.length) return { title: 'At the gate', tone: '', detail: `You play ${colorName(color)}.` }
  if (!footing) return null
  if (free && footing.portal) {
    const isMate = boardAt(history.at(-1).key).isCheckmate()
    return { title: 'Portal', tone: 'good', detail: isMate ? 'Checkmate.' : `You have a stable advantage of ${evalFor(color, footing.cp)}.` }
  }
  if (free) return { title: footing.stable ? 'Stable' : 'Cleared', tone: '', detail: 'Go back or play on.' }
  return { title: 'Unstable', tone: 'bad', detail: 'Play on until it is stable.' }
}

export const noteOnMove = (color, { san, isTheory, seen, cost }) =>
  cost ? `${san}: a book move, but it goes from ${drop(color, ...cost)}.`
  : !isTheory ? `${san}: not in the book.`
  : `${san}: a book move, ${seen ? `played ${plural(seen, 'time')} before` : 'new to you'}.`

export const remarks = {
  ambush: ({ color, san }) => ({ title: 'Ambush', tone: 'bad', detail: `${colorName(color)} plays ${san} this time. Play on until it is stable.` }),
  reclaimed: count => ({ title: 'Reclaimed', tone: 'good', detail: `You have back the ${roomsOf(count)} you lost here.` }),
  repaired: (san, old) => ({ title: 'Repaired', tone: 'good', detail: `${san} improves on ${old}.` }),
  same: san => ({ detail: `You already played ${san}. Try another move.` }),
  held: san => ({ note: `${san} holds.` }),
  failure: message => ({ title: 'Error', tone: 'bad', detail: message }),
}

export const pointing = {
  back: { title: 'Go back', detail: 'One move towards town.', tone: '' },
  move: (san, isCleared) => ({ title: `Play ${san}`, detail: isCleared ? 'You have cleared this room.' : 'You have not cleared this room.', tone: '' }),
  fog: { title: 'Fog', detail: 'Find the way there on the board.', tone: '' },
  stuck: { title: 'Unstable', detail: 'There is no way back until it is stable.', tone: 'bad' },
}

export const captions = {
  found: (found, all) => `Good moves found here: ${found} of ${all}`,
  outside: 'Outside the book',
  held: (held, all) => `Moves held: ${held} of ${all}`,
  stake: count => (count ? `${roomsOf(count)} at stake` : ''),
  won: (count, color) => `Lines won as ${colorName(color)}: ${count}`,
}

// How a game ended on the board, as { title, detail, tone }.
export function ending({ result, cp, lost }, { side, key }) {
  if (result === 'died') {
    const cause = boardAt(key).isGameOver() ? 'The game is over.' : 'The refutation failed.'
    return { title: 'You died', tone: 'bad', detail: `${cause}${lost ? ` You lose ${roomsOf(lost)}.` : ''}` }
  }
  if (result === 'won') return { title: 'Won', tone: 'good', detail: boardAt(key).isCheckmate() ? 'Checkmate.' : `A stable advantage of ${evalFor(side, cp)}.` }
  if (result === 'drawn') return { title: 'Drawn', tone: '', detail: 'Neither side made a mistake.' }
  return { title: 'Lost', tone: 'bad', detail: `It ended at ${evalFor(side, cp)}.` }
}

// What a trip came to, as { title, detail, badges, tone }. `place` is where a
// trainee died, as { name, move }.
export function news({ result, via, cp, banked, isRecord, lost, rose }, { color, level, place }) {
  if (result === 'died') {
    return {
      title: lost ? `${roomsOf(lost)} lost` : 'Nothing lost', tone: 'bad', badges: [],
      detail: lost ? `Win them back by clearing the position after ${place.move} in the ${place.name}.` : 'You had no new rooms with you.',
    }
  }
  const way = via === 'portal' ? `Through the portal, at ${evalFor(color, cp)}.` : 'On foot.'
  if (rose) {
    return {
      title: `Level ${level.number} reached`, tone: 'rose', badges: isRecord ? [RECORD] : [],
      detail: `${roomsOf(banked)} brought home. ${way}`,
    }
  }
  return {
    title: banked ? `${roomsOf(banked)} brought home` : 'No new rooms', tone: banked ? 'good' : '',
    detail: way, badges: isRecord ? [RECORD] : [],
  }
}

export const gate = {
  name: color => `${colorName(color)}\u2019s dungeon`,
  level: ({ number, name, rating }) => `Level ${number} \u00b7 ${name} \u00b7 opponent ${rating}`,
  progress: (cleared, goal) => `${percent(cleared)} cleared, next level at ${percent(goal)}`,
  rooms: ({ score, best, carried }) =>
    !score ? 'No rooms yet' : carried ? `${roomsOf(score)}, ${carried} at stake` : `${roomsOf(score)}, best run ${best}`,
  grave: (count, place) => `${roomsOf(count)} to win back after ${place.move}`,
  action: isAway => (isAway ? 'Continue' : 'Set out'),
}

export const rules = goal => [
  ['Goal', 'Clear rooms and bring them back to town. A room is a position where it is your move.'],
  ['Stable', 'No ordinary move loses much. Reaching stable ground clears the rooms behind you. You may go back or play on.'],
  ['Unstable', 'You must play on until it is stable.'],
  ['Ambush', 'On the way back, the opponent may choose another reply that leads to unstable ground.'],
  ['Portal', 'A stable, big advantage opens a portal straight to town.'],
  ['Mistake', 'A move that gives away a big advantage. Switch sides and refute it, or die. Book moves never count.'],
  ['Death', 'The rooms of the run stay where you fell. Clear that position to win them back. If you die first, they are gone.'],
  ['Levels', `Reach town with ${percent(goal)} cleared to meet a stronger opponent.`],
  ['Map', 'Point at a room to see its position, and click to go there. On a touch screen, tap twice.'],
]
