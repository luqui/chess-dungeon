import { boardAt } from './book.js'
import { LEVELS } from './levels.js'
import { evalFor, limitFor, plural, colorName } from './wording.js'

// Everything that the game says. A `title` names the state of play. A `detail` gives the
// facts of it, or what to do. A `note` is about the last move. Evals are White's.
//
// Each room that is not cleared gives one loot. Loot is carried, dropped and brought home. Rooms stay where they are.

const drop = (color, from, to) => `${evalFor(color, from)} to ${evalFor(color, to)}`
const RECORD = 'Best haul yet'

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
    return { title: 'Portal', tone: 'good', detail: isMate ? 'Checkmate.' : `You have a stable advantage of ${evalFor(color, footing.cp)}. There is no loot from here on.` }
  }
  if (free) return { title: footing.stable ? 'Safe' : 'Cleared', tone: '', detail: 'Go deeper, or climb home.' }
  return { title: 'Danger', tone: 'bad', detail: 'The way home is barred. Play on until it is safe.' }
}

export const noteOnMove = (color, { san, isTheory, seen, cost }) =>
  cost ? `${san}: a book move, but it goes from ${drop(color, ...cost)}.`
  : !isTheory ? ''
  : `${san}: a book move, ${seen ? `played ${plural(seen, 'time')} before` : 'new to you'}.`

export const remarks = {
  ambush: ({ color, san }) => ({ title: 'Ambush', tone: 'bad', detail: `${colorName(color)} plays ${san} this time. Play on until it is safe.` }),
  reclaimed: { title: 'Loot recovered', tone: 'good', detail: 'You pick up the loot you dropped here.' },
  repaired: (san, old) => ({ title: 'Repaired', tone: 'good', detail: `${san} improves on ${old}.` }),
  same: san => ({ detail: `You already played ${san}. Try another move.` }),
  held: san => ({ note: `${san} holds.` }),
  failure: message => ({ title: 'Error', tone: 'bad', detail: message }),
}

export const climb = rooms => `\u2191 Climb \u00b7 ${rooms} to town`

export const pointing = {
  back: { title: 'Climb', detail: 'One room closer to town.', tone: '' },
  move: (san, isCleared) => ({ title: `Play ${san}`, detail: isCleared ? 'You have cleared this room.' : 'You have not cleared this room.', tone: '' }),
  fog: { title: 'Unexplored', detail: 'Find the move on the board.', tone: '' },
  stuck: { title: 'Danger', detail: 'The way home is barred until it is safe.', tone: 'bad' },
}

export const captions = {
  found: (found, all) => `Good moves found here: ${found} of ${all}`,
  outside: 'Outside the book',
  held: (held, all) => `Moves held: ${held} of ${all}`,
  progress: ({ home, goal }) => `${home} of ${goal} loot`,
  stake: count => (count ? `Loot: ${count}` : ''),
  won: (count, color) => `Lines won as ${colorName(color)}: ${count}`,
}

// How a game ended on the board, as { title, detail, tone }.
export function ending({ result, cp, lost }, { side, key }) {
  if (result === 'died') {
    const cause = boardAt(key).isGameOver() ? 'The game is over.' : 'The refutation failed.'
    return { title: 'You died', tone: 'bad', detail: `${cause}${lost ? ` You drop ${lost} loot.` : ''}` }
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
      title: lost ? `${lost} loot dropped` : 'Nothing lost', tone: 'bad', badges: [],
      detail: lost ? `Pick it up by reaching the position after ${place.move} in the ${place.name}. It stays there until you do.` : 'You carried no loot.',
    }
  }
  const way = via === 'portal' ? `Through the portal, at ${evalFor(color, cp)}.` : 'On foot.'
  if (rose) {
    return {
      title: `Level ${level.number} reached`, tone: 'rose', badges: isRecord ? [RECORD] : [],
      detail: `${banked} loot brought home. ${way}`,
    }
  }
  return {
    title: banked ? `${banked} loot brought home` : 'No loot', tone: banked ? 'good' : '',
    detail: way, badges: isRecord ? [RECORD] : [],
  }
}

// What is said when a level opens, as { depth, name, detail }.
export const ceremony = ({ number, name, rating }) => ({
  depth: `Level ${number}`, name,
  detail: number > LEVELS ? '' : `Your opponent is now rated ${rating}.`,
})

export const achieved = {
  level: ({ number, rating }) => `Level ${number} \u00b7 opponent ${rating}`,
  progress: ({ home, goal }, level) => `${home} of ${goal} loot for level ${level + 1}`,
  haul: ({ best, carried }) => (carried ? `Carrying ${carried} loot` : best ? `Best haul ${best}` : 'No haul yet'),
}

export const gate = {
  name: color => `${colorName(color)}\u2019s gate`,
  closed: away => `Finish your run as ${colorName(away)} first`,
  graves: (count, places) => `${count} loot to pick up ${places.length > 1 ? `in ${places.length} places` : `after ${places[0].move}`}`,
  action: isAway => (isAway ? 'Continue' : 'Set out'),
}

export const rules = goal => [
  ['Goal', 'Clear rooms and bring their loot back to town. A room is a position where it is your move.'],
  ['Gates', 'You go in as White or as Black. Loot and levels count for both.'],
  ['Loot', 'You take one loot from each room that is not cleared, as you enter it. The room only stays cleared if you bring its loot home.'],
  ['Safe', 'Few players at your level would go wrong here. Reaching safe ground clears the rooms behind you. You may climb or go deeper.'],
  ['Danger', 'Players at your level often go wrong here. You must play on until it is safe. You keep the loot you find there only if you get out.'],
  ['Ambush', 'On the way back, the opponent may choose another reply that leads into danger.'],
  ['Portal', 'A big advantage on safe ground opens a portal straight to town. There is no loot in that room, or beyond it.'],
  ['Mistake', 'A move that gives away a big advantage. Switch sides and refute it, or die. Book moves never count.'],
  ['Death', 'You drop your loot where you fell, and its rooms go dark. Reach that position to pick it up. It stays there until you do.'],
  ['Levels', `Bring home ${goal} loot to reach the next level. The opponent there is stronger.`],
  ['Map', 'Your way from town is the bright thread. Gold roots are cleared, and dark ones are not explored. Click a root to go there. On a touch screen, tap twice.'],
]
