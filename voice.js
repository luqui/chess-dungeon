import { boardAt, other } from './book.js'
import { isLow, isOut } from './flame.js'
import { BRILLIANT, GOOD, GREAT } from './merit.js'
import { evalFor, limitFor, numbered, plural, colorName } from './wording.js'

// Everything that the game says. A `title` names the state of play. A `detail` gives the
// facts of it, or what to do. A `note` is about the last move. Evals are White's.
//
// Loot is counted in elos, as if they were money. They are carried, dropped and brought home.
// Rooms stay where they are.

const drop = (color, from, to) => `${evalFor(color, from)} to ${evalFor(color, to)}`
const times = multiplier => `\u00d7${multiplier}`
const elos = count => plural(count, 'elo')
const RECORD = 'Best haul yet'

// Where a game stands, or null while that is not known yet.
export function standing(game, isDungeon) {
  const { color, side, recovery, review, refuted, footing, free, history, stands } = game
  if (recovery?.done) {
    const { san, held, evals } = recovery
    return { title: 'Refuted', tone: 'good', detail: `${san} was a mistake. After ${plural(held, 'move')} it is still ${evalFor(side, evals.at(-1))}.` }
  }
  if (recovery?.isSunk) {
    return { title: 'Advantage lost', tone: 'bad', detail: `You are at ${evalFor(side, recovery.evals.at(-1))}, but had to stay ${limitFor(side, recovery.hold)}. Your moves gave too much away. Go back and find a better one.` }
  }
  if (recovery) {
    const { san, best, cp, hold, held, hint } = recovery
    const cause = held ? '' : `It took you from ${drop(color, best, cp)}. `
    return { title: `Refute ${san}`, tone: 'bad', detail: `${cause}Play ${colorName(side)} and ${hint ? 'follow the arrow. This move is hard to find' : `stay ${limitFor(side, hold)}`}.` }
  }
  if (review) {
    const { moves, highCp, cp } = review
    return { title: 'Slide', tone: 'bad', detail: `From ${drop(color, highCp, cp)} in ${plural(moves.length, 'move')}. Improve one of them.` }
  }
  if (refuted) return { title: 'Try again', tone: '', detail: `Find a better move than ${refuted.san}.` }
  if (!isDungeon) return { title: 'Practice', tone: '', detail: `You play ${colorName(color)}.` }
  if (game.theirTurn && game.isWalking) return { title: `${colorName(other(color))} to move`, tone: '', detail: 'Take a door, move their pieces, or let them choose.' }
  if (!history.length) return { title: 'At the gate', tone: '', detail: `You play ${colorName(color)}.` }
  if (!footing) return null
  if (free && footing.portal) {
    const isMate = boardAt(history.at(-1).key).isCheckmate()
    return { title: 'Portal', tone: 'good', detail: isMate ? 'Checkmate.' : `You have a stable advantage of ${evalFor(color, footing.cp)}. There are no elos from here on.` }
  }
  if (free && isLow(stands)) return { title: isOut(stands) ? 'Lantern out' : 'Lantern low', tone: '', detail: 'You are losing here. It is time to climb home.' }
  if (free) return { title: footing.stable ? 'Safe' : 'Cleared', tone: '', detail: 'Go deeper, or climb home.' }
  return { title: 'Danger', tone: 'bad', detail: 'The way home is barred. Play on until it is safe.' }
}

const merits = { [GOOD]: 'a good move', [GREAT]: 'a great move', [BRILLIANT]: 'a brilliant move' }
const praise = ({ merit, isBest }) => (isBest && merit < BRILLIANT ? 'the best move' : merits[merit])

// `earned` tells the merit of the move, whether it is the best, and how many elos came of it, and by
// what multiplier, if it could earn any.
export const noteOnMove = (color, { san, isTheory, seen, cost, earned }) =>
  earned?.count ? `${san} is ${isTheory ? 'a book move' : praise(earned)}. You earn ${elos(earned.count)}${earned.times > 1 ? `, at ${times(earned.times)}` : ''}.`
  : cost ? `${san}: a book move, but it goes from ${drop(color, ...cost)}.`
  : !isTheory ? ''
  : `${san}: a book move, ${seen ? `played ${plural(seen, 'time')} before` : 'new to you'}.`

export const remarks = {
  ambush: ({ color, san }) => ({ title: 'Ambush', tone: 'bad', detail: `${colorName(color)} plays ${san} this time. Play on until it is safe.` }),
  reclaimed: { title: 'Elos recovered', tone: 'good', detail: 'You pick up the elos you dropped here.' },
  repaired: (san, old) => ({ title: 'Repaired', tone: 'good', detail: `${san} improves on ${old}.` }),
  same: san => ({ detail: `You already played ${san}. Try another move.` }),
  hurt: multiplier => ({ note: `You lose a heart.${multiplier ? ` Your multiplier falls to ${times(multiplier)}.` : ''}` }),
  slip: san => ({ note: `${san} does not hold. You lose a heart.` }),
  held: san => ({ note: `${san} holds.` }),
  failure: message => ({ title: 'Error', tone: 'bad', detail: message }),
}

export const climb = halls => `Climb to town \u00b7 ${halls}`

export const pointing = {
  home: { title: 'To town', detail: 'You climb the last stair.', tone: '' },
  portal: { title: 'Step through', detail: 'The portal takes you and your elos to town.', tone: 'good' },
  back: { title: 'Climb', detail: 'One hall closer to town.', tone: '' },
  move: (san, isCleared) => ({ title: `Play ${san}`, detail: isCleared ? 'You have cleared this room.' : 'You have not cleared this room.', tone: '' }),
  reply: (san, isCleared) => ({ title: `Follow ${san}`, detail: isCleared ? 'You have cleared this room.' : 'You have not cleared this room.', tone: '' }),
  refuted: san => ({ title: `Play ${san}`, detail: 'You have refuted this move. It costs a heart again.', tone: 'bad' }),
  loot: depth => ({ title: 'To your elos', detail: `Go down ${plural(depth, 'level')}. You stop where the way parts, or if you are caught.`, tone: '' }),
  fog: { title: 'Shut door', detail: 'Find the move on the board.', tone: '' },
  stuck: { title: 'Danger', detail: 'The way home is barred until it is safe.', tone: 'bad' },
}

export const captions = {
  found: (found, all) => `Good moves found here: ${found} of ${all}`,
  retry: 'Go back to try another move',
  reviewed: ({ at, san }) => `You played ${numbered(at, san)}`,
  held: (held, all) => `Moves held: ${held} of ${all}`,
  progress: ({ home, goal }) => `${home} of ${goal} elos`,
  hearts: (left, all) => `Hearts: ${left} of ${all}`,
  multiplier: times,
  combo: (multiplier, points, all) => `Multiplier ${times(multiplier)}, ${points} of ${all} towards the next`,
  stake: count => (count ? `+${elos(count)}` : ''),
  won: (count, color) => `Lines won as ${colorName(color)}: ${count}`,
}

// How a game ended on the board, as { title, detail, tone }.
export function ending({ result, cp, lost, isGone }, { side, key }) {
  if (result === 'died') {
    const cause = boardAt(key).isGameOver() ? 'The game is over.' : 'You are out of hearts.'
    return { title: 'You died', tone: 'bad', detail: `${cause}${lost ? ` You ${isGone ? 'lose' : 'drop'} ${elos(lost)}${isGone ? ' for good' : ''}.` : ''}` }
  }
  if (result === 'won') return { title: 'Won', tone: 'good', detail: boardAt(key).isCheckmate() ? 'Checkmate.' : `A stable advantage of ${evalFor(side, cp)}.` }
  if (result === 'drawn') return { title: 'Drawn', tone: '', detail: 'Neither side made a mistake.' }
  return { title: 'Lost', tone: 'bad', detail: `It ended at ${evalFor(side, cp)}.` }
}

// What a trip came to, as { title, detail, badges, tone }. `place` is where a
// trainee died, as { name, move }.
export function news({ result, via, cp, banked, isRecord, lost, isGone, rose }, { color, level, place }) {
  if (result === 'died' && lost && isGone) {
    return { title: `${elos(lost)} lost`, tone: 'bad', badges: [], detail: `You were checkmated, so ${lost === 1 ? 'it is' : 'they are'} gone for good.` }
  }
  if (result === 'died') {
    return {
      title: lost ? `${elos(lost)} dropped` : 'Nothing lost', tone: 'bad', badges: [],
      detail: lost ? `Pick ${lost === 1 ? 'it' : 'them'} up by reaching the position after ${place.move} in the ${place.name}. ${lost === 1 ? 'It stays' : 'They stay'} there until you do.` : 'You carried no elos.',
    }
  }
  const way = via === 'portal' ? `Through the portal, at ${evalFor(color, cp)}.` : 'On foot.'
  if (rose) {
    return {
      title: `Level ${level.number} reached`, tone: 'rose', badges: isRecord ? [RECORD] : [],
      detail: `${elos(banked)} brought home. ${way}`,
    }
  }
  return {
    title: banked ? `${elos(banked)} brought home` : 'No elos', tone: banked ? 'good' : '',
    detail: way, badges: isRecord ? [RECORD] : [],
  }
}

// What is said when a level opens, as { depth, name, detail }.
export const ceremony = ({ number, name, rating }) => ({
  depth: `Level ${number}`, name,
  detail: `You have passed a rating of ${rating}.`,
})

export const achieved = {
  rating: (rating, carried) => `You: ${rating}${carried ? ` \u00b7 effective ${rating + carried}` : ''}`,
  level: ({ number, name }) => `Level ${number} \u00b7 ${name}`,
  progress: ({ home, goal }, level) => `${home} of ${goal} elos for level ${level + 1}`,
  haul: ({ best, carried }) => (carried ? `Carrying ${elos(carried)}` : best ? `Best haul ${best}` : 'No haul yet'),
}

export const gate = {
  name: color => `${colorName(color)} Gate`,
  closed: away => `Finish your run as ${colorName(away)} first`,
  graves: (count, places) => `${elos(count)} to pick up ${places.length > 1 ? `in ${places.length} places` : `after ${places[0].move}`}`,
  action: isAway => (isAway ? 'Continue' : 'Set out'),
}

export const rules = [
  'Loot the infinite dungeon of chess positions for precious elo.',
  "You earn elo when you make a move that's good for your level. But you have to bring it back to town. Make many good moves without making mistakes to increase your elo multiplier.",
  'Go deeper in the dungeon by making moves, and climb back out by undoing them. You can roam freely until the opponent makes a threat. Then you have to neutralize the threat before you can keep walking. A candle marks a door once you have cleared what is behind it.',
  "To get to town, climb back up and hope you aren't ambushed with a threat you can't handle. Or keep going down until you reach a winning position, and find a portal back to town.",
  'Your lantern shows how your last move left you. It burns low when you are losing, and climbing back to a better position brightens it. It does not tell when the opponent makes a mistake. In danger it does not change.',
  'If you make a mistake, you lose a heart and start a battle. To win it, you have to refute the mistake: play the other side and show how they would punish it. Every mistake in the battle costs another heart. Lose all your hearts and you die: you drop your looted elo and wake up in town. You can go back for it. If you are checkmated, it is gone for good.',
]
