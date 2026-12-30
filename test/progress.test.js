import test from 'node:test'
import assert from 'node:assert/strict'
import { memoryStorage } from './fixture.js'
import { Hints } from '../hints.js'
import { PROGRESS_KEYS, mirrored, pack, replace, restore, unpack } from '../progress.js'
import { Quest } from '../quest.js'

const contents = storage => Object.fromEntries(PROGRESS_KEYS.map(key => [key, storage.getItem(key)]).filter(([, value]) => value !== null))

function memoryBackup(initial = {}) {
  const items = new Map(Object.entries(initial))
  return { load: async () => Object.fromEntries(items), set: async (k, v) => { items.set(k, v) }, remove: async k => { items.delete(k) } }
}

function played(level) {
  const storage = memoryStorage()
  const quest = new Quest(storage)
  quest.putOn(level)
  storage.setItem('openings-settings', '{"sound":"off"}')
  new Hints(storage).remind('threat', '')
  storage.setItem('openings-tree', JSON.stringify({ w: { edges: {}, ends: {} }, b: { edges: {}, ends: {} } }))
  return storage
}

test('what is packed on one device replaces all progress on another', () => {
  const [from, to] = [played(3), played(5)]
  to.setItem('openings-progress', '{}')
  replace(to, unpack(pack(from)))
  assert.deepEqual(contents(to), contents(from))
  assert.equal(new Quest(to).level.number, 3)
})

test('a file that is not saved progress is refused', () => {
  const packed = JSON.parse(pack(played(3)))
  const altered = saved => JSON.stringify({ ...packed, saved: { ...packed.saved, ...saved } })
  for (const text of ['', 'null', '[]', '{}', '{"game":"chess-dungeon"}', JSON.stringify({ ...packed, version: 99 }), JSON.stringify({ ...packed, saved: {} }),
    altered({ 'openings-dungeon': '{' }), altered({ 'openings-dungeon': 5 }), altered({ 'openings-tree': '{"w":3}' }), altered({ 'openings-hints': '{}' }), altered({ elsewhere: '1' })]) {
    assert.throws(() => unpack(text), /not saved progress/, text)
  }
})

test('storage that is mirrored comes back from its backup after it was lost, and only then', async () => {
  const backup = memoryBackup()
  const storage = mirrored(memoryStorage(), backup)
  replace(storage, unpack(pack(played(4))))
  storage.setItem('openings-tree', '{"new":1}')
  storage.removeItem('openings-settings')

  const evicted = memoryStorage()
  await restore(evicted, backup)
  assert.deepEqual(contents(evicted), contents(storage))

  const kept = memoryStorage({ 'openings-tree': '{"newer":1}' })
  await restore(kept, backup)
  assert.deepEqual(contents(kept), { 'openings-tree': '{"newer":1}' })
})

test('progress from before there was a backup is backed up', async () => {
  const [storage, backup] = [played(2), memoryBackup()]
  await restore(storage, backup)
  assert.deepEqual(await backup.load(), contents(storage))
})
