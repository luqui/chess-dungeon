// Walks of many halls, one step at a time. An ambush, danger, a mistake or the end of the trip stops the trainee.
//
// - `rest()` passes the time between two steps.
// - `isStopped()` tells after each rest whether they were told to stop.

// Goes through a door, and on by the way to dropped loot for as long as there is only one. Loot that the trainee picks up stops them too.
//
// - `towardLoot(line)` gives the only move that leads there from a hall, or null, as in castle.js.
// - `walk(uci)` takes one step. It resolves as Expedition.walk() does.
export async function descend(trip, uci, { towardLoot, walk = move => trip.walk(move), rest, isStopped }) {
  for (let next = uci; next; next = towardLoot(trip.history.map(h => h.uci))) {
    if (await walk(next) !== 'good' || trip.reclaimed) return
    await rest()
    if (isStopped()) return
  }
}

// Goes up to town. `climb()` takes one step, and resolves as Expedition.back() does.
export async function ascend(trip, { climb = () => trip.back(), rest, isStopped }) {
  while (trip.free && await climb() === 'back') {
    await rest()
    if (isStopped()) return
  }
}
