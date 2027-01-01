import { boardAt, other } from './book.js'
import { isLow, isOut } from './flame.js'
import { BRILLIANT, GOOD, GREAT } from './merit.js'
import { colorName, evalFor, ownEval, pictured, plural } from './wording.js'

// Everything that the game says. A `title` names the state of play. A `detail` gives the
// facts of it, or what to do. A `note` is about the last move. Evals are White's. What the picture shows is `pictured`.
//
// Loot is counted in elos, as if they were money. They are carried, dropped and brought home.
// Rooms stay where they are.

const drop = (color, from, to) => `${evalFor(color, from)} to ${evalFor(color, to)}`
const times = multiplier => `\u00d7${multiplier}`
const elos = count => plural(count, 'elo')
const RECORD = 'Best haul yet'

// What the opening on the board is called, by its name in the book if it has one.
export const opening = (name, hasBegun) => name ?? (hasBegun ? 'Off-book' : 'Starting position')

// Where a game stands, or null while that is not known yet.
export function standing(game) {
  const { color, side, recovery, refuted, footing, free, history, stands } = game
  if (recovery?.done) {
    const { san, held, evals } = recovery
    return { title: 'Refuted', tone: 'good', detail: pictured(`${san} was a mistake. After ${plural(held, 'move')} ${colorName(side)} still has ${ownEval(evals.at(-1))}.`) }
  }
  if (recovery?.isSunk) {
    return { title: 'Advantage lost', tone: 'bad', detail: pictured('Your moves gave too much away. Go back and find a better one.') }
  }
  if (recovery) {
    const { san, best, cp, hold, held, hint } = recovery
    const cause = held ? '' : `It took you from ${drop(color, best, cp)}. `
    return { title: `Refute ${san}`, tone: 'bad', detail: pictured(`${cause}Play ${colorName(side)} and ${hint ? 'follow the arrow. This move is hard to find' : `stay above ${ownEval(hold)}`}.`) }
  }
  if (refuted) return { title: 'Try again', tone: '', detail: pictured(`Find a better move than ${refuted.san}.`) }
  if (game.theirTurn && game.isWalking) return { title: `${colorName(other(color))} to move`, tone: '', detail: pictured('Take a door, move their pieces, or let them choose.') }
  if (!history.length) return { title: pictured('At the gate'), tone: '', detail: pictured(`You play ${colorName(color)}.`) }
  if (!footing) return null
  if (free && footing.portal) {
    const isMate = boardAt(history.at(-1).key).isCheckmate()
    return { title: 'Portal', tone: 'good', detail: pictured(isMate ? 'Checkmate.' : `You have a stable advantage of ${evalFor(color, footing.cp)}. There are no elos from here on.`) }
  }
  if (free && isLow(stands)) return { title: pictured(isOut(stands) ? 'Lantern out' : 'Lantern low'), tone: '', detail: pictured('You are losing here. It is time to climb home.') }
  if (free) return { title: pictured(footing.stable ? 'Safe' : 'Cleared'), tone: '', detail: pictured('Go deeper, or climb home.') }
  return { title: 'Danger', tone: 'bad', detail: pictured("You can't go up until you reach a safe position.") }
}

const merits = { [GOOD]: 'a good move', [GREAT]: 'a great move', [BRILLIANT]: 'a brilliant move' }
const praise = ({ merit, isBest }) => (isBest && merit < BRILLIANT ? 'the best move' : merits[merit])

// `earned` tells the merit of the move, whether it is the best, and how many elos came of it, if it could earn any.
export const noteOnMove = (color, { san, isTheory, seen, cost, earned }) =>
  earned?.count && !isTheory ? `${san} is ${praise(earned)}.`
  : cost && !earned?.count ? `${san}: a book move, but it goes from ${drop(color, ...cost)}.`
  : !isTheory ? ''
  : pictured(`${san}: a book move, ${seen ? `played ${plural(seen, 'time')} before` : 'new to you'}.`)

export const remarks = {
  ambush: ({ color, san }) => ({ title: 'Ambush', tone: 'bad', detail: pictured(`${colorName(color)} plays ${san} this time. Play on until it is safe.`) }),
  reclaimed: { title: 'Elos recovered', tone: 'good', detail: pictured('You pick up the elos you dropped here.') },
  hurt: multiplier => ({ note: pictured(`You lose a heart.${multiplier ? ` Your multiplier falls to ${times(multiplier)}.` : ''}`) }),
  slip: san => ({ note: `${san} does not hold.` }),
  held: san => ({ note: pictured(`${san} holds.`) }),
  failure: message => ({ title: 'Error', tone: 'bad', detail: message }),
}

export const climb = 'Climb back to town'

const beyond = isCleared => pictured(isCleared ? 'You have cleared this room.' : 'You have not cleared this room.')

export const pointing = {
  home: { title: 'To town', detail: pictured('You climb the last stair.'), tone: '' },
  portal: { title: 'Step through', detail: pictured('The portal takes you and your elos to town.'), tone: 'good' },
  back: { title: 'Climb', detail: pictured('One hall closer to town.'), tone: '' },
  move: (san, isCleared) => ({ title: `Play ${san}`, detail: beyond(isCleared), tone: '' }),
  reply: (san, isCleared) => ({ title: `Follow ${san}`, detail: beyond(isCleared), tone: '' }),
  refuted: san => ({ title: `Play ${san}`, detail: 'You have refuted this move. It costs a heart again.', tone: 'bad' }),
  loot: count => ({ title: `To your ${elos(count)}`, detail: pictured('You stop where the way parts, or if you are caught.'), tone: '' }),
  fog: isBrilliant => ({ title: 'Shut door', detail: isBrilliant ? 'There is a brilliant move to find in this position.' : 'Find the move on the board.', tone: '' }),
  stuck: { title: 'Danger', detail: "You can't go up until you reach a safe position.", tone: 'bad' },
}

export const captions = {
  duel: (here, limit, held, all) => `Eval ${here}, to be kept above ${limit}, moves held: ${held} of ${all}`,
  progress: ({ home, goal }) => `${home} of ${goal} elos`,
  hearts: (left, all) => `Hearts: ${left} of ${all}`,
  multiplier: times,
  combo: (multiplier, points, all) => `Multiplier ${times(multiplier)}, ${points} of ${all} towards the next`,
  stake: count => (count ? `+${elos(count)}` : ''),
}

// How the trainee died, as { title, detail, tone }.
export const ending = ({ lost, isGone }) =>
  ({ title: 'You died', tone: 'bad', detail: lost ? `You ${isGone ? 'lose' : 'drop'} ${elos(lost)}${isGone ? ' for good' : ''}.` : '' })

// What a trip came to, as { title, detail, badges, tone }. `place` is where a
// trainee died, as { name, move }. Its name is null if it is in no opening.
export function news({ result, via, cp, banked, isRecord, lost, isGone, rose }, { color, level, place }) {
  if (result === 'died' && lost && isGone) {
    return { title: `${elos(lost)} lost`, tone: 'bad', badges: [], detail: `You were checkmated, so ${lost === 1 ? 'it is' : 'they are'} gone for good.` }
  }
  if (result === 'died') {
    return {
      title: lost ? `${elos(lost)} dropped` : 'Nothing lost', tone: 'bad', badges: [],
      detail: lost ? `After ${place.move}${place.name ? ` in the ${place.name}` : ', off-book'}.` : pictured('You carried no elos.'),
    }
  }
  const way = pictured(via === 'portal' ? `Through the portal, at ${evalFor(color, cp)}.` : 'On foot.')
  if (rose) {
    return {
      title: `Level ${level.number} reached`, tone: 'rose', badges: isRecord ? [RECORD] : [],
      detail: `${elos(banked)} brought home.`,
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
  haul: ({ best, carried }) => (carried ? `Carrying ${elos(carried)}` : best ? `Best haul ${best}` : ''),
}

export const gate = {
  name: color => `${colorName(color)} Gate`,
  closed: away => `Finish your run as ${colorName(away)} first`,
  graves: (count, places) => `${elos(count)} to pick up ${places.length > 1 ? `in ${places.length} places` : `after ${places[0].move}`}`,
  action: (isAway, isLocked) => (isAway ? 'Continue' : isLocked ? 'Unlock' : 'Set out'),
}

// What is said the first time that a matter comes up, by the names in hints.js.
export const hints = {
  elos: 'You pick up elos when you make moves that are above average for your rating. Carry them back to town to keep them.',
  ambush: 'This is an ambush. Your opponent caught you by surprise with a dangerous move.',
  threat: "There is a threat, so you can't go up until you reach a safe position.",
  heart: 'You made a mistake and lost a heart. If you lose them all, you drop your elos and wake up in town.',
  battle: 'This is a battle \u2014 show how your opponent would punish your mistake to win the battle.',
  multiplier: 'Your multiplier went up, so good moves earn more elos. It resets when you go back to town.',
  stumble: 'Your mistake lowered your multiplier.',
  portal: 'You are winning. The portal takes you and your elos straight to town.',
  lantern: 'Your lantern shows you the strength of your position. You reached this weak position by playing many small inaccuracies. You may want to turn back.',
  death: 'Your elos lie where you fell. Go back there to pick them up.',
  grave: 'This pile marks the way to the elos that you dropped. Tap it to go there.',
}

const providers = { google: 'Google', apple: 'Apple' }

// About the full game, and the account that it takes.
export const shop = {
  offer: ({ hasInvite, limit, price }) => ({
    title: limit ? `${limit.toLocaleString('en')} positions explored` : 'The full game',
    detail: hasInvite ? 'Your invitation covers the price of the full game. You pay nothing. Sign in to go on.'
      : `Explore without a limit, from any level, on all your devices, in as many dungeons as you like. You pay ${price} once.`,
  }),
  waiting: { title: 'One moment', detail: 'Your payment is on its way.' },
  late: { title: 'Still waiting', detail: 'Your payment takes longer than usual. The full game opens as soon as it arrives.' },
  thanks: { title: 'The full game is yours', detail: 'Your dungeon is saved to your account.' },
  unreachable: { title: 'No connection', detail: 'The shop cannot be reached. Try again later.' },
  left: count => (count ? `${plural(count, 'free position')} left` : 'No free positions left'),
  buy: 'Buy the full game',
  get: 'Get the full game',
  signIn: 'Sign in',
  continueWith: provider => `Continue with ${providers[provider]}`,
  nameNew: 'Name of the new dungeon',
  rename: 'New name of this dungeon',
  remove: name => `Delete the dungeon \u201c${name}\u201d on all your devices? This cannot be undone.`,
  forget: 'Delete your account, with the full game and all dungeons saved to it? This cannot be undone.',
  failure: message => `That did not work: ${message}.`,
}
