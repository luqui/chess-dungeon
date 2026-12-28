// The key events of a game, as cues for sounds: { kind: 'loot', count }, { kind: 'multiplier', count }
// for one that went up to `count`, or a `kind` of 'portal', 'mistake', 'ambush' or 'death' alone. The moves on the board are 'move', 'capture' or 'check'.

// Whether a portal is open is null while that is not known.
const portalIn = ({ footing, free }) => (footing ? !!free && !!footing.portal : null)

const stateOf = game => ({
  recovery: game.recovery, hearts: game.hearts, ambushes: game.ambushes, outcome: game.outcome, portal: portalIn(game),
  carried: game.dungeon?.quest.carried ?? 0, multiplier: game.dungeon?.quest.multiplier ?? 1, goal: game.dungeon?.quest.goal,
})

const loot = count => (count > 0 ? [{ kind: 'loot', count }] : [])

function cuesBetween(before, { recovery, hearts, ambushes, outcome, portal, carried, multiplier, goal }) {
  if (outcome) {
    if (before.outcome) return []
    if (outcome.result === 'died') return [{ kind: 'death' }]
    return loot(outcome.rose ? goal : outcome.banked)
  }
  // Each mistake costs a heart, where there are any.
  const isMistake = hearts === undefined ? recovery && recovery !== before.recovery : hearts < before.hearts
  if (isMistake) return [{ kind: 'mistake' }]
  const hasOpened = portal && before.portal === false
  return [
    ...(ambushes > before.ambushes ? [{ kind: 'ambush' }] : []), ...(hasOpened ? [{ kind: 'portal' }] : []), ...loot(carried - before.carried),
    ...(multiplier > before.multiplier ? [{ kind: 'multiplier', count: multiplier }] : []),
  ]
}

// What is heard when the board goes from one line to another, given by their moves, or null. Only single steps are heard,
// and nothing is if there was no line `before`.
export function cueOfStep(before, after) {
  if (!before || Math.abs(before.length - after.length) !== 1) return null
  const [shorter, longer] = before.length < after.length ? [before, after] : [after, before]
  if (!shorter.every(({ uci }, i) => uci === longer[i].uci)) return null
  const { san } = longer.at(-1)
  return { kind: longer === before ? 'move' : /[+#]/.test(san) ? 'check' : san.includes('x') ? 'capture' : 'move' }
}

// Listens to a game, or an expedition, from now on. The result tells what has happened since
// it was last asked.
export function listenTo(game) {
  let before = stateOf(game)
  if (!game.history?.length) before.portal = false
  return () => {
    const now = stateOf(game)
    const cues = cuesBetween(before, now)
    before = { ...now, portal: now.portal ?? before.portal }
    return cues
  }
}
