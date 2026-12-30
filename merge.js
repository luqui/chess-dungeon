import { Explorer, STORAGE_KEY } from './explorer.js'
import { GOAL, Quest } from './quest.js'
import { KEY } from './saved.js'

// Two copies of a dungeon that were played apart become one that has all that is in either.
//
// - What was explored, cleared, refuted or seen in either is so in both. A move was played as often as in the copy with more.
// - Each elo is in one place: at home if either brought it home, else on the trip, else in a grave.
// - The level is the higher rating, raised by the elos that only the other brought home.
// - There is one trip: `mine`, if I am on one, else `theirs`. It carries what either did, and the rooms of the other
//   are cleared.
const COLORS = ['w', 'b']
const union = (...lists) => [...new Set(lists.flat())]
const both = (mine, theirs, join) => Object.fromEntries(union(Object.keys(theirs), Object.keys(mine)).map(key =>
  [key, key in mine && key in theirs ? join(mine[key], theirs[key]) : mine[key] ?? theirs[key]]))
const either = (mine, theirs) => ({ ...theirs, ...mine })

const joinRooms = (mine, theirs) => ({
  ...theirs, ...mine, cleared: !!(mine.cleared || theirs.cleared), ...((mine.portal || theirs.portal) && { portal: true }),
})
const joinDoors = (mine, theirs) => ({
  first: mine.first, added: union(mine.added, theirs.first, theirs.added).filter(uci => !mine.first.includes(uci)),
})

const joinSides = (mine, theirs) => ({
  ...theirs, ...mine,
  rooms: both(mine.rooms, theirs.rooms, joinRooms),
  refuted: both(mine.refuted, theirs.refuted, union),
  doors: both(mine.doors, theirs.doors, joinDoors),
  ...(mine.repliesFor === null ? { replies: theirs.replies, repliesFor: theirs.repliesFor }
    : { replies: mine.repliesFor === theirs.repliesFor ? either(mine.replies, theirs.replies) : mine.replies }),
  // The grades of a place belong together.
  ...Object.fromEntries(['merits', 'best', 'gradedFor'].map(part =>
    [part, { ...theirs[part], ...Object.fromEntries(Object.keys(mine.merits).filter(key => key in mine[part]).map(key => [key, mine[part][key]])) }])),
})

const isHome = ({ away, trip, sides }, color, key) => !!sides[color].rooms[key]?.cleared && !(away === color && trip.includes(key))

function joinGraves(graves, elsewhere) {
  const taken = new Set(elsewhere)
  const joined = new Map()
  for (const { color, line, rooms, elos } of graves) {
    const id = [color, ...line].join(' ')
    const free = elos.filter(elo => !taken.has(elo))
    free.forEach(elo => taken.add(elo))
    const same = joined.get(id)
    joined.set(id, { color, line, rooms: union(same?.rooms ?? [], rooms), elos: [...same?.elos ?? [], ...free] })
  }
  return [...joined.values()].filter(({ elos }) => elos.length)
}

const ratingOf = ({ level, spent, hoard }) => level * GOAL + hoard.length - spent

function joinQuests(mine, theirs) {
  const [ahead, behind] = ratingOf(theirs) > ratingOf(mine) ? [theirs, mine] : [mine, theirs]
  const hoard = union(ahead.hoard, behind.hoard)
  const isThere = new Set(hoard)
  const purse = union(mine.purse, theirs.purse).filter(elo => !isThere.has(elo))
  // Those who were put on a level may have more than it takes.
  const levels = hoard.length > ahead.hoard.length ? Math.max(0, Math.floor((hoard.length - ahead.spent) / GOAL)) : 0
  const traveller = mine.away || !theirs.away ? mine : theirs
  const { away, journey, hearts, points } = traveller
  const trip = union(...[mine, theirs].filter(quest => quest.away === away).map(quest => quest.trip))
    .filter(key => ![mine, theirs].some(quest => isHome(quest, away, key)))
  return {
    ...theirs, ...mine, away, journey, hearts, points, trip, hoard, purse,
    level: ahead.level + levels, spent: ahead.spent + levels * GOAL, best: Math.max(mine.best, theirs.best),
    graves: joinGraves([...mine.graves, ...theirs.graves], [...hoard, ...purse]),
    sides: Object.fromEntries(COLORS.map(color => [color, joinSides(mine.sides[color], theirs.sides[color])])),
  }
}

const joinTrees = (mine, theirs) => {
  const byMove = join => (a, b) => both(a, b, (a, b) => both(a, b, join))
  return {
    edges: byMove(Math.max)(mine.edges, theirs.edges), levels: byMove(Math.min)(mine.levels ?? {}, theirs.levels ?? {}),
    ends: both(mine.ends, theirs.ends, (a, b) => (a === 'won' ? a : b)),
  }
}

// Takes and returns what is stored of a dungeon, as { key: text }.
export function merged(mine, theirs) {
  const [quests, trees] = [saved => new Quest(saved).state, saved => new Explorer(saved, { theory: () => [] }).trees]
    .map(read => [mine, theirs].map(saved => read({ getItem: key => saved[key] ?? null })))
  return {
    [KEY]: JSON.stringify(joinQuests(...quests)),
    [STORAGE_KEY]: JSON.stringify(Object.fromEntries(COLORS.map(color => [color, joinTrees(trees[0][color], trees[1][color])]))),
  }
}
