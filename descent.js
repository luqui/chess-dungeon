// Walks through a door, and on by the way to dropped loot for as long as there is only one. An ambush, a mistake or the
// end of the trip stops the trainee, and so does loot that they pick up.
//
// - `towardLoot(line)` gives the only move that leads there from a hall, or null, as in castle.js.
// - `walk(uci)` takes one step. It resolves as Expedition.walk() does.
// - `rest()` passes the time between two steps.
export async function descend(trip, uci, { towardLoot, walk = move => trip.walk(move), rest }) {
  for (let next = uci; next; next = towardLoot(trip.history.map(h => h.uci))) {
    if (await walk(next) !== 'good' || trip.reclaimed) return
    await rest()
  }
}
