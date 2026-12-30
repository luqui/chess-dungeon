import { readFileSync } from 'node:fs'
import { loadMaia } from '../maia.js'
import { Book, START, applyUci } from '../book.js'

// Builds a book from nested { uci: { cp, games, next } }. A move without `next` leaves the book.
export function makeBook(root) {
  const positions = {}
  const add = (key, moves) => {
    positions[key] = { moves: {} }
    for (const [uci, { cp, games = 0, next }] of Object.entries(moves)) {
      positions[key].moves[uci] = [cp, next ? games : 0]
      if (next) add(applyUci(key, uci).key, next)
    }
  }
  add(START, root)
  return new Book({ positions })
}

const places = new Map([['', START]])

// The position after a line.
export function at(...line) {
  const id = line.join(' ')
  if (!places.has(id)) places.set(id, applyUci(at(...line.slice(0, -1)), line.at(-1)).key)
  return places.get(id)
}

// A reproducible source of randomness.
export function seeded(state) {
  return () => (state = (state * 48271) % 2147483647) / 2147483647
}

export function memoryStorage(initial = {}) {
  const items = new Map(Object.entries(initial))
  return { getItem: k => items.get(k) ?? null, setItem: (k, v) => items.set(k, v), removeItem: k => items.delete(k), entries: () => [...items] }
}

// Maia as it ships with the page.
let loading
export async function maia(rating, moves) {
  loading ??= loadMaia(readFileSync(new URL('../vendor/maia/maia3-5m.onnx', import.meta.url)))
  return (await loading)(rating, moves)
}
