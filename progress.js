import { Explorer, KEYS as EXPLORER_KEYS } from './explorer.js'
import { Hints, KEY as HINTS_KEY } from './hints.js'
import { Quest } from './quest.js'
import { KEYS as QUEST_KEYS, readSaved } from './saved.js'

export const SETTINGS_KEY = 'openings-settings'
// All that is stored of a player, in whatever has the methods of localStorage.
export const DUNGEON_KEYS = [...QUEST_KEYS, ...EXPLORER_KEYS]
export const PROGRESS_KEYS = [...DUNGEON_KEYS, HINTS_KEY, SETTINGS_KEY]

const GAME = 'chess-dungeon'
const VERSION = 1

export const savedIn = (storage, keys = PROGRESS_KEYS) => Object.fromEntries(keys.map(key => [key, storage.getItem(key)]).filter(([, value]) => value !== null))

// The progress in a storage, as the text of a file.
export const pack = storage => JSON.stringify({ game: GAME, version: VERSION, saved: savedIn(storage) })

// What `pack` wrote, for `replace`.
export function unpack(text) {
  try {
    const { game, version, saved } = JSON.parse(text)
    if (game !== GAME || version !== VERSION || !Object.keys(saved).length) throw new Error('it is of another kind')
    return checked(saved, PROGRESS_KEYS)
  } catch (cause) {
    throw new Error('this file is not saved progress of Chess Dungeon', { cause })
  }
}

function checked(saved, keys) {
  for (const [key, value] of Object.entries(saved)) if (!keys.includes(key) || typeof value !== 'string') throw new Error(`it has a bad ${key}`)
  tryOut(saved)
  return saved
}

const through = (content, stream) => new Response(new Blob([content]).stream().pipeThrough(stream))

// A dungeon alone, without the settings of the device, as bytes. It may be empty.
export const packDungeon = storage => through(JSON.stringify(savedIn(storage, DUNGEON_KEYS)), new CompressionStream('gzip')).arrayBuffer()
export const unpackDungeon = async bytes => checked(await through(bytes, new DecompressionStream('gzip')).json(), DUNGEON_KEYS)

// How many positions were explored in a dungeon, as either colour.
export const positionsIn = storage =>
  Object.values(readSaved(storage)?.sides ?? {}).reduce((sum, { rooms }) => sum + Object.keys(rooms).length, 0)

// Throws if the game could not start from this progress.
function tryOut(saved) {
  const storage = { getItem: key => saved[key] ?? null, setItem() {}, removeItem() {} }
  for (const value of Object.values(saved)) if (typeof JSON.parse(value) !== 'object') throw new Error('it is not a record')
  const quest = new Quest(storage)
  if (!Number.isInteger(quest.level.number)) throw new Error('it has no level')
  if (saved[SETTINGS_KEY] && !JSON.parse(saved[SETTINGS_KEY])) throw new Error('it has no settings')
  new Hints(storage)
  const explorer = new Explorer(storage, { theory: () => [] })
  for (const color of ['w', 'b']) for (const part of [explorer.edges(color), explorer.ends(color)]) Object.keys(part)
}

export const replaceDungeon = (storage, saved) => replace(storage, saved, DUNGEON_KEYS)

export function replace(storage, saved, keys = PROGRESS_KEYS) {
  for (const key of keys) {
    if (key in saved) storage.setItem(key, saved[key])
    else storage.removeItem(key)
  }
}

// A storage that also tells a backup of each change. A backup has the methods `load`, `set` and `remove`, all async.
export const mirrored = (storage, backup) => ({
  getItem: key => storage.getItem(key),
  setItem(key, value) {
    storage.setItem(key, value)
    backup.set(key, value).catch(console.error)
  },
  removeItem(key) {
    storage.removeItem(key)
    backup.remove(key).catch(console.error)
  },
})

// Fills a storage that lost everything from its backup. Any other storage fills the backup.
export async function restore(storage, backup) {
  const saved = savedIn(storage)
  if (Object.keys(saved).length) await Promise.all(Object.entries(saved).map(([key, value]) => backup.set(key, value)))
  else replace(storage, await backup.load())
}
