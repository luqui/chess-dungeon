import test from 'node:test'
import assert from 'node:assert/strict'
import { START, applyUci, boardAt, historyOf } from '../book.js'
import { Dungeon } from '../dungeon.js'
import { Explorer } from '../explorer.js'
import { merged } from '../merge.js'
import { DUNGEON_KEYS } from '../progress.js'
import { Quest } from '../quest.js'
import { memoryStorage, seeded } from './fixture.js'

const savedIn = storage => Object.fromEntries(DUNGEON_KEYS.map(key => [key, storage.getItem(key)]).filter(([, text]) => text !== null))
const questOf = saved => new Quest(memoryStorage(saved))
const treesOf = saved => new Explorer(memoryStorage(saved), { theory: () => [] }).trees
const read = saved => Object.fromEntries(Object.entries(saved).map(([key, text]) => [key, JSON.parse(text)]))

const recalled = make => {
  const known = new Map()
  return key => known.get(key) ?? known.set(key, make(key)).get(key)
}
const movesAt = recalled(key => boardAt(key).moves({ verbose: true }).map(m => m.lan).sort().slice(0, 3))

// Someone who goes on in a dungeon by the rules, for some steps at random.
function played(saved, random, steps) {
  const storage = memoryStorage(saved)
  const [quest, explorer] = [new Quest(storage), new Explorer(storage, { theory: () => [] })]
  const pick = list => list[Math.floor(random() * list.length)]
  for (let i = 0; i < steps; i++) {
    const color = quest.away ?? pick(['w', 'b'])
    const dungeon = new Dungeon(quest, color, async () => ({}))
    const line = quest.state.journey?.line ?? []
    const history = historyOf(line)
    const turn = random()
    if (turn < 0.7 && line.length < 6) {
      const key = history.at(-1)?.key ?? START
      const uci = pick(movesAt(key))
      dungeon.appraise(key, { merits: { [uci]: 1 + Math.floor(random() * 3) }, best: [uci] })
      dungeon.earn(history, uci)
      dungeon.seeDoors(key, [uci])
      if (random() < 0.2) dungeon.refute(key, pick(movesAt(key)))
      const next = [...history, { from: key, uci, ...applyUci(key, uci) }]
      explorer.record(color, next, { start: line.length, level: quest.level.number })
      random() < 0.7 ? dungeon.clear(next) : dungeon.reach(next)
      dungeon.saveJourney({ line: [...line, uci] })
    } else if (quest.away) {
      explorer.record(color, history, { start: line.length, result: turn < 0.85 ? 'won' : 'lost' })
      if (turn < 0.85) quest.goHome()
      else dungeon.die(history)
    }
  }
  return savedIn(storage)
}

const everywhere = ({ hoard, purse, graves }) => [...hoard, ...purse, ...graves.flatMap(({ elos }) => elos)]
const isIn = (some, all) => some.every(item => all.has(item))

// Two copies of one dungeon that were played apart, many times over.
const COPIES = Array.from({ length: 100 }, (_, i) => {
  const random = seeded((i + 1) * 7919)
  const common = played({}, random, Math.floor(random() * 60))
  const [mine, theirs] = [0, 0].map(() => played(common, random, Math.floor(random() * 80)))
  return { mine, theirs, random, common, seed: `seed ${i + 1}` }
})
const pairs = check => COPIES.forEach(check)

test('a merged dungeon has all that is in either copy', () => pairs(({ mine, theirs, seed }) => {
  const saved = merged(mine, theirs)
  const [whole, trees] = [questOf(saved), treesOf(saved)]
  for (const part of [mine, theirs]) {
    const quest = questOf(part)
    assert.ok(isIn(everywhere(quest.state), new Set(everywhere(whole.state))), `${seed}: elos`)
    assert.ok(isIn(quest.state.hoard, new Set(whole.state.hoard)), `${seed}: what is home stays there`)
    assert.ok(whole.rating >= quest.rating && whole.best >= quest.best, `${seed}: rating`)
    for (const color of ['w', 'b']) {
      const [side, all] = [quest.side(color), whole.side(color)]
      for (const [key, { cleared, portal }] of Object.entries(side.rooms)) assert.ok(all.rooms[key] && (!cleared || all.rooms[key].cleared) && (!portal || all.rooms[key].portal), `${seed}: ${key}`)
      for (const [key, ucis] of Object.entries(side.refuted)) assert.ok(isIn(ucis, new Set(all.refuted[key])), seed)
      for (const [key, { first, added }] of Object.entries(side.doors)) assert.ok(isIn([...first, ...added], new Set(Object.values(all.doors[key]).flat())), seed)
      for (const [key, moves] of Object.entries(treesOf(part)[color].edges)) for (const uci in moves) assert.ok(trees[color].edges[key][uci] >= moves[uci], seed)
    }
  }
}))

test('no elo is counted twice, and the level is what the elos at home are worth', () => pairs(({ mine, theirs, seed }) => {
  const { state, progress: { home, goal } } = questOf(merged(mine, theirs))
  assert.equal(new Set(everywhere(state)).size, everywhere(state).length, seed)
  assert.ok(home >= 0 && home < goal, `${seed}: ${home} at home`)
  assert.equal(state.spent, (state.level - 1) * goal, seed)
}))

test('to merge again changes nothing, and it does not matter whose copy is whose, but for the trip', () => pairs(({ mine, theirs, common, seed }) => {
  const once = merged(mine, theirs)
  assert.deepEqual(read(merged(mine, mine)), read(merged(mine, {})), seed)
  for (const part of [mine, theirs, common]) assert.equal(questOf(merged(once, part)).rating, questOf(once).rating, seed)
  assert.deepEqual(read(merged(once, once)), read(once), seed)
  const about = saved => {
    const { rating, state: { hoard, sides } } = questOf(saved)
    return [rating, hoard.toSorted(), Object.keys(sides.w.rooms).sort(), Object.keys(sides.b.rooms).sort()]
  }
  assert.deepEqual(about(once), about(merged(theirs, mine)), seed)
}))

test('the trip of this device goes on, and whichever way it ends, the dungeon is sound', () => pairs(({ mine, theirs, random, seed }) => {
  const saved = merged(mine, theirs)
  const [quest, before, other] = [saved, mine, theirs].map(questOf)
  assert.deepEqual([quest.away, quest.state.journey, quest.hearts], [(before.away ? before : other).away, (before.away ? before : other).state.journey, (before.away ? before : other).hearts], seed)
  for (const act of ['goHome', 'die']) {
    const later = questOf(saved)
    if (!later.away) return
    const color = later.away
    const dungeon = new Dungeon(later, color, async () => ({}))
    const cleared = Object.keys(before.side(color).rooms).filter(key => dungeon.isCleared(key) && !before.state.trip.includes(key) && before.side(color).rooms[key].cleared)
    if (act === 'die') dungeon.die(historyOf(later.state.journey.line))
    else later.goHome()
    assert.ok(cleared.every(key => dungeon.isCleared(key)), `${seed}: what was cleared before the trip stays so`)
  }
  played(saved, random, 40)
}))
