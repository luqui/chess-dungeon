import test from 'node:test'
import assert from 'node:assert/strict'
import { Cloud, plan } from '../cloud.js'
import { positionsIn, replaceDungeon } from '../progress.js'
import { Quest } from '../quest.js'
import { standIn } from '../server/standin.mjs'
import { memoryStorage, seeded } from './fixture.js'

const url = 'https://server.test'
const gameUrl = 'https://game.test/chess/'
const at = room => JSON.stringify(`room ${room}`)

function world() {
  const server = standIn({ url, gameUrl })
  let made = 0
  // A device whose connection is `ok`, or loses each request or each `answer` for a while.
  function device() {
    const storage = memoryStorage()
    const it = { link: 'ok' }
    const fetch = async (...args) => {
      if (it.link === 'cut') throw new TypeError('no connection')
      const response = await server.serve(new Request(...args))
      it.onAnswer?.()
      if (it.link === 'answer') throw new TypeError('the answer was lost')
      return response
    }
    const cloud = new Cloud({ storage, server: url, seller: 'stripe', fetch })
    const signIn = async (person, options) => {
      server.person = person
      let to = cloud.signInAt('google', options)
      while (to.startsWith(url)) to = (await server.serve(new Request(to))).headers.get('location')
      return cloud.arrive(to)
    }
    const rooms = () => Object.keys(new Quest(storage).side('w').rooms).sort()
    // Explores a room that nobody else did.
    const explore = () => {
      const room = JSON.parse(at(++made))
      const quest = new Quest(cloud.storage)
      quest.side('w').rooms[room] = { cleared: true }
      quest.save()
      return room
    }
    return Object.assign(it, { storage, cloud, signIn, rooms, explore })
  }
  const paid = async person => {
    const it = device()
    await it.signIn(person)
    await server.pay(`google:${person}`)
    await it.cloud.sync()
    return it
  }
  return { server, device, paid }
}

test('a session only counts on the device that asked for it, and leaves no trace in the address', async () => {
  const { device } = world()
  const [mine, theirs] = [device(), device()]
  const address = `${gameUrl}#session=stolen&nonce=x`
  assert.deepEqual(theirs.cloud.arrive(address), { address: gameUrl, wantsToBuy: false, hasPaid: false })
  assert.equal(theirs.cloud.isSignedIn, false)
  assert.deepEqual(await mine.signIn('ann', { wantsToBuy: true }), { address: gameUrl, wantsToBuy: true, hasPaid: false })
  assert.equal(mine.cloud.isSignedIn, true)
  assert.equal(mine.cloud.arrive(`${gameUrl}?bought`).hasPaid, true)
})

test('an invitation is kept until its owner signs in, and unlocks the game then', async () => {
  const { server, device } = world()
  const answer = await server.serve(new Request(`${url}/invites`, { method: 'POST', headers: { authorization: 'Bearer admin' }, body: '{}' }))
  const friend = device()
  assert.equal(friend.cloud.arrive((await answer.json()).url).address, gameUrl)
  assert.deepEqual([friend.cloud.hasInvite, friend.cloud.isPaid], [true, false])
  await friend.signIn('ben')
  await friend.cloud.sync()
  assert.deepEqual([friend.cloud.hasInvite, friend.cloud.isPaid], [false, true])
})

test('the account outlives a loss of the connection, but not the end of the session', async () => {
  const { server, paid } = world()
  const it = await paid('ann')
  it.link = 'cut'
  await assert.rejects(it.cloud.sync())
  assert.equal(it.cloud.isPaid, true)
  it.link = 'ok'
  await server.serve(new Request(`${url}/account`, { method: 'DELETE', headers: { authorization: `Bearer ${JSON.parse(it.storage.getItem('openings-account')).session}` } }))
  await assert.rejects(it.cloud.sync())
  assert.deepEqual([it.cloud.isPaid, it.cloud.isSignedIn], [false, false])
})

test('a new device gets the dungeon, and each gets what the other explored', async () => {
  const { paid } = world()
  const one = await paid('ann')
  one.explore()
  await one.cloud.sync()
  const two = await paid('ann')
  assert.deepEqual(two.rooms(), one.rooms())
  two.explore()
  await two.cloud.sync()
  await one.cloud.sync()
  assert.deepEqual(one.rooms(), two.rooms())
  assert.equal(one.cloud.dungeons.length, 1)
})

test('an answer that is lost makes no second dungeon', async () => {
  const { paid } = world()
  const it = await paid('ann')
  const other = await paid('ann')
  it.explore()
  let answers = 0
  it.onAnswer = () => { it.link = ++answers === 2 ? 'answer' : 'ok' }
  await assert.rejects(it.cloud.sync())
  assert.equal(answers, 2, 'the one to the dungeon that it sent')
  Object.assign(it, { onAnswer: null, link: 'ok' })
  it.explore()
  await it.cloud.sync()
  await other.cloud.sync()
  assert.deepEqual([other.rooms().length, other.cloud.dungeons.length], [2, 1])
})

test('what is explored without an account comes along, also next to what the account has', async () => {
  const { paid, device } = world()
  const one = await paid('ann')
  one.explore()
  await one.cloud.sync()
  const two = device()
  const room = two.explore()
  await two.signIn('ann')
  await two.cloud.sync()
  assert.deepEqual(two.rooms(), [...one.rooms(), room].sort())
  await one.cloud.sync()
  assert.deepEqual([one.rooms(), one.cloud.dungeons.length], [two.rooms(), 1])
  await one.cloud.create('Sicilian')
  await one.cloud.sync()
  const three = device()
  const own = three.explore()
  await three.signIn('ann')
  await three.cloud.sync()
  assert.deepEqual([three.rooms(), three.cloud.dungeon.name], [[own], 'Dungeon 2'], 'with several, it stays one of its own')
})

test('what is erased or loaded on one device does not mix with what the server has', async () => {
  const { paid } = world()
  const [one, two] = [await paid('ann'), await paid('ann')]
  one.explore()
  await one.cloud.sync()
  two.cloud.startAnew(() => replaceDungeon(two.cloud.storage, {}))
  const room = two.explore()
  await two.cloud.sync()
  await one.cloud.sync()
  assert.deepEqual([one.rooms(), one.cloud.dungeons.length], [[room], 1])
  one.explore()
  two.explore()
  await one.cloud.sync()
  await two.cloud.sync()
  assert.equal(two.rooms().length, 3, 'but later changes do')
})

test('dungeons can be made, opened, renamed and deleted', async () => {
  const { paid } = world()
  const it = await paid('ann')
  const first = it.explore()
  await it.cloud.create('Sicilian')
  assert.deepEqual([it.rooms(), it.cloud.dungeon.name], [[], 'Sicilian'])
  it.explore()
  await it.cloud.rename('Najdorf')
  const { id } = it.cloud.dungeons.find(({ name }) => name === 'Dungeon 1')
  await it.cloud.open(id)
  assert.deepEqual([it.rooms(), it.cloud.dungeon.name], [[first], 'Dungeon 1'])
  await it.cloud.remove()
  await it.cloud.sync()
  assert.equal(it.cloud.dungeon.name, 'Najdorf')
  assert.equal(it.rooms().length, 1)
  await it.cloud.remove()
  await it.cloud.sync()
  assert.deepEqual([it.rooms(), it.cloud.dungeons.length, it.cloud.isDirty], [[], 0, false])
})

test('no dungeon gives way to another before the server has it', async () => {
  const { paid } = world()
  const it = await paid('ann')
  it.explore()
  const before = it.rooms()
  it.link = 'cut'
  for (const act of ['create', 'open', 'rename', 'remove', 'signOut']) await assert.rejects(it.cloud[act]('x'), act)
  assert.deepEqual([it.rooms(), it.cloud.isSignedIn], [before, true])
})

test('whoever signs out keeps the dungeon, and finds it again as the same one, but another person does not get it', async () => {
  const { server, paid } = world()
  const it = await paid('ann')
  it.explore()
  await it.cloud.signOut()
  const later = it.explore()
  await it.signIn('ann')
  await it.cloud.sync()
  assert.deepEqual([it.cloud.dungeons.length, it.rooms().includes(later)], [1, true])
  await it.cloud.signOut()
  await it.signIn('ben')
  await server.pay('google:ben')
  await it.cloud.sync()
  const ann = await paid('ann')
  it.explore()
  await it.cloud.sync()
  await ann.cloud.sync()
  assert.equal(ann.rooms().length, 2)
})

test('whoever has a dungeon of their own gets that one on the device of another, and leaves theirs alone', async () => {
  const { paid } = world()
  const [ann, ben] = [await paid('ann'), await paid('ben')]
  ann.explore()
  const room = ben.explore()
  await ben.cloud.sync()
  await ann.cloud.signOut()
  await ann.signIn('ben')
  await ann.cloud.sync()
  assert.deepEqual([ann.rooms(), ann.cloud.dungeons.length], [[room], 1])
})

test('a game that is about to start anew stores nothing more', async () => {
  const { paid } = world()
  const it = await paid('ann')
  it.cloud.onReplace = () => it.cloud.close()
  it.explore()
  await it.cloud.create('Other')
  it.explore()
  assert.deepEqual(it.rooms(), [])
})

test('the plan never drops what only the device has', () => {
  const dungeons = [null, { id: 'a', base: null }, { id: 'a', base: 'r1' }]
  const remotes = [[], [{ id: 'a', revision: 'r1' }], [{ id: 'a', revision: 'r2' }], [{ id: 'b', revision: 'r1' }]]
  for (const dungeon of dungeons) for (const remote of remotes) for (const isDirty of [true, false]) for (const isEmpty of [true, false]) {
    const { act } = plan({ dungeon, isDirty, isEmpty }, remote)
    const told = JSON.stringify({ dungeon, remote, isDirty, isEmpty, act })
    const isOnServer = dungeon?.base && !isDirty
    if (act === 'open') assert.ok(isOnServer || (isEmpty && !dungeon) || (dungeon?.base === null && !isDirty), told)
    if (act === 'merge') assert.ok(!dungeon || isDirty, told)
    if (act === 'rest') assert.ok(remote.some(({ id, revision }) => id === dungeon.id && revision === dungeon.base) && !isDirty, told)
    if (act === 'push') assert.ok(!remote.some(({ id, revision }) => id === dungeon.id && revision !== dungeon.base), told)
  }
})

test('whatever becomes of the connection, no room is lost, and all devices agree in the end', async () => {
  for (let seed = 1; seed <= 60; seed++) {
    const random = seeded(seed * 7919)
    const { paid } = world()
    const devices = [await paid('ann'), await paid('ann'), await paid('ann')]
    const explored = new Set()
    const log = []
    let made = 1
    const attempt = async (it, act) => { try { await act() } catch (error) { if (it.link === 'ok') throw new Error(`seed ${seed}: ${log.join(', ')}`, { cause: error }) } }
    for (let step = 0; step < 40; step++) {
      const which = Math.floor(random() * devices.length)
      const it = devices[which]
      it.link = random() < 0.6 ? 'ok' : random() < 0.5 ? 'cut' : 'answer'
      const turn = random()
      log.push(`${which} ${it.link} ${turn.toFixed(2)}`)
      // The player may go on whenever the server answers.
      it.onAnswer = () => { if (random() < 0.3) explored.add(it.explore()) }
      if (turn < 0.3) explored.add(it.explore())
      else if (turn < 0.4) await attempt(it, () => it.cloud.create('New').then(() => { made++ }).catch(error => { if (!/not saved/.test(error.message)) throw error }))
      else if (turn < 0.55 && it.cloud.dungeons.length) await attempt(it, () => it.cloud.open(it.cloud.dungeons.at(-1).id).catch(error => { if (!/no such|meanwhile|not saved/.test(error.message)) throw error }))
      else if (turn < 0.7) await Promise.all(devices.map(other => attempt(other, () => other.cloud.sync())))
      else await attempt(it, () => it.cloud.sync())
      it.onAnswer = null
    }
    for (const it of devices) it.link = 'ok'
    for (let round = 0; round < 2; round++) for (const { cloud } of devices) await cloud.sync()
    const reader = devices[0]
    assert.ok(reader.cloud.dungeons.length <= made, `seed ${seed}: only the player makes another dungeon`)
    const found = new Set()
    const holds = new Map()
    for (const { id } of [...reader.cloud.dungeons]) {
      await reader.cloud.open(id)
      reader.rooms().forEach(room => found.add(room))
      holds.set(id, reader.rooms())
    }
    assert.deepEqual([...explored].filter(room => !found.has(room)), [], `seed ${seed}: ${log.join(', ')}`)
    for (const it of devices.slice(1)) assert.deepEqual(it.rooms(), holds.get(it.cloud.dungeon.id), `seed ${seed}`)
  }
})

test('positions are counted for both colours, and in what older games saved', () => {
  const storage = memoryStorage()
  assert.equal(positionsIn(storage), 0)
  const quest = new Quest(storage)
  Object.assign(quest.side('w').rooms, { a: {}, b: {} })
  quest.side('b').rooms.a = {}
  quest.save()
  assert.equal(positionsIn(storage), 3)
  replaceDungeon(storage, {})
  storage.setItem('openings-dungeon-w', JSON.stringify({ version: 1, level: 1, rooms: { a: { cleared: true } } }))
  assert.equal(positionsIn(storage), 1)
})
