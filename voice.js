import { boardAt, other } from './book.js'
import { MOST, STEP } from './combo.js'
import { levelInfo } from './levels.js'
import { BRILLIANT, GOOD, GREAT } from './merit.js'
import { evalFor, limitFor, plural, colorName } from './wording.js'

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
  const { color, side, recovery, review, refuted, footing, free, history } = game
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
  if (!history.length) return { title: 'At the gate', tone: '', detail: `You play ${colorName(color)}.` }
  if (game.theirTurn && game.isWalking) return { title: `${colorName(other(color))} to move`, tone: '', detail: 'Take an open door, or let them choose.' }
  if (!footing) return null
  if (free && footing.portal) {
    const isMate = boardAt(history.at(-1).key).isCheckmate()
    return { title: 'Portal', tone: 'good', detail: isMate ? 'Checkmate.' : `You have a stable advantage of ${evalFor(color, footing.cp)}. There are no elos from here on.` }
  }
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

export const climb = halls => `\u2191 Climb \u00b7 ${halls} to town`

export const pointing = {
  home: { title: 'To town', detail: 'You climb the last stair.', tone: '' },
  portal: { title: 'Step through', detail: 'The portal takes you and your elos to town.', tone: 'good' },
  back: { title: 'Climb', detail: 'One hall closer to town.', tone: '' },
  move: (san, isCleared) => ({ title: `Play ${san}`, detail: isCleared ? 'You have cleared this room.' : 'You have not cleared this room.', tone: '' }),
  reply: (san, isCleared) => ({ title: `Follow ${san}`, detail: isCleared ? 'You have cleared this room.' : 'You have not cleared this room.', tone: '' }),
  refuted: san => ({ title: `Play ${san}`, detail: 'You have refuted this move. It costs a heart again.', tone: 'bad' }),
  loot: depth => ({ title: 'To your elos', detail: `Go down ${plural(depth, 'level')}. You stop where the way parts, or if you are caught.`, tone: '' }),
  fog: { title: 'Shut door', detail: 'Find the move on the board.', tone: '' },
  unmet: san => ({ title: `Reply ${san}`, detail: 'Only your opponent can open this door.', tone: '' }),
  stuck: { title: 'Danger', detail: 'The way home is barred until it is safe.', tone: 'bad' },
}

export const captions = {
  found: (found, all) => `Good moves found here: ${found} of ${all}`,
  retry: 'Go back to try another move',
  held: (held, all) => `Moves held: ${held} of ${all}`,
  progress: ({ home, goal }) => `${home} of ${goal} elos`,
  hearts: (left, all) => `Hearts: ${left} of ${all}`,
  multiplier: times,
  combo: (multiplier, points, all) => `Multiplier ${times(multiplier)}, ${points} of ${all} towards the next`,
  stake: count => (count ? `+${elos(count)}` : ''),
  won: (count, color) => `Lines won as ${colorName(color)}: ${count}`,
}

// How a game ended on the board, as { title, detail, tone }.
export function ending({ result, cp, lost }, { side, key }) {
  if (result === 'died') {
    const cause = boardAt(key).isGameOver() ? 'The game is over.' : 'You are out of hearts.'
    return { title: 'You died', tone: 'bad', detail: `${cause}${lost ? ` You drop ${elos(lost)}.` : ''}` }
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

export const rules = (goal, hearts) => [
  ['Goal', 'Clear rooms and bring elos back to town. A room is a position where it is your move.'],
  ['Gates', 'You go in as White or as Black. Elos and levels count for both.'],
  ['Elos', `A good move earns 1 elo, a great move 2, and a brilliant move 3 elos. That depends on how many players of your effective elo would do as well. For a good move it is at most 70%, and for a great one 40%. A brilliant move is the best there is, and at most 10% find one as good. It leaves a diamond among your elos. A move that most players find earns nothing. A book move earns 1 at most. A seal on the board tells what a move was: bronze for good, silver for great, and blue for brilliant. A gold seal marks the best move, which earns as a good or great one. A book move has a seal with a book. A seal is dull if you earn nothing for it. Each position pays for the best move you have found there. You start with a rating of ${levelInfo(1).rating}, and each elo you bring home adds 1.`],
  ['Effective elo', 'Your rating plus the elos you carry. Your opponent plays at that strength. Danger, hints and what your moves earn go by it too. It falls back when you drop your elos.'],
  ['Multiplier', `Each good, great or brilliant move also fills a bar, by 1, 2 or 3 points. Every ${STEP} points raise your multiplier by one, up to ${times(MOST)} at most. A move that pays earns that many times its elos. A mistake lowers the multiplier by two, and empties the bar. It stays with you from run to run.`],
  ['Safe', 'Few players of your effective elo would go wrong here. Reaching safe ground clears the rooms behind you, but they only stay cleared if you get home. You may climb or go deeper.'],
  ['Danger', 'Players of your effective elo often fall behind here. A chance to win is no danger. You must play on until it is safe. You keep the elos you earn there only if you get out.'],
  ['Ambush', 'You pass through halls where the opponent is to move. When you leave one, up or down, they may choose another reply. If it leads into danger, you are caught in it.'],
  ['Portal', 'A big advantage on safe ground opens a portal straight to town, at the end of the hall. Click it to step through. No move earns elos in that room, or beyond it.'],
  ['Mistake', 'A move that gives away a big advantage. It costs a heart, and lowers your multiplier. Then you switch sides and must refute it. An arrow shows you any move that most somewhat stronger players would miss. You may go back to try another move at any time. Book moves never count.'],
  ['Hearts', `You set out with ${hearts}. Each mistake costs one, and so does each move that fails in a refutation. Losing the advantage there by several weak moves costs one too. You get them all back in town.`],
  ['Death', 'You die when you run out of hearts, or are checkmated. You drop your elos where you fell, and the rooms of that run go dark. Reach that position to pick them up. They stay there until you do.'],
  ['Levels', `Bring home ${goal} elos to reach the next level. Ratings are those of rapid on Chess.com.`],
  ['Map', 'You are in the lowest hall. Each door is a move, and one with a question mark is a good move you have not found. The opponent has shut doors for likely replies you have not met. The arches are pale for the moves of White, and dark for those of Black. A boarded-up one is a mistake you have refuted. A candle marks a room that is still clear. A gold line leads to a great move, and a diamond to a brilliant one. An arrow and a heap of gold point to elos you dropped, and tell how many levels down they are. Click the heap to go all the way, until the way parts or you are caught. Click a door to go there, or anywhere above to climb one hall. On a touch screen, tap twice. The arrow keys do the same: left and right go along the doors, down goes in, and up climbs. While you walk, the opponent waits. Press down at the stair to let them move. They answer at once when you play on the board.'],
]
