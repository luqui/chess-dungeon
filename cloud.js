import { merged } from './merge.js'
import { DUNGEON_KEYS, packDungeon, positionsIn, replaceDungeon, savedIn, unpackDungeon } from './progress.js'

export const ACCOUNT_KEY = 'openings-account'
const TRIES = 4

// What to do so that a device and the server hold the same dungeon, without losing what was played on either. The device has the
// `dungeon` that it last held in common with the server, as { id, base }, or null. Its `base` is the revision of then, or
// null if the server never had it. `isDirty` tells whether the device changed it since, and `isEmpty` whether nothing was ever explored in it.
// `remote` are those on the server, as { id, revision }, the latest first. Resolves to
// - { act: 'rest' }
// - { act: 'push' }, to save the dungeon under its own name
// - { act: 'fork' }, to save it as another dungeon
// - { act: 'open', id }, to replace it by one from the server
// - { act: 'merge', id }, to add one from the server to it
export function plan({ dungeon, isDirty, isEmpty }, remote) {
  const open = ({ id }) => ({ act: 'open', id })
  const merge = ({ id }) => ({ act: 'merge', id })
  if (!dungeon) {
    if (isEmpty && remote.length) return open(remote[0])
    // With several, nobody knows which one it should go to.
    return remote.length === 1 ? merge(remote[0]) : { act: 'fork' }
  }
  const theirs = remote.find(({ id }) => id === dungeon.id)
  if (!theirs) return dungeon.base === null ? { act: 'push' } : isDirty || !remote.length ? { act: 'fork' } : open(remote[0])
  if (theirs.revision === dungeon.base) return { act: isDirty ? 'push' : 'rest' }
  return isDirty ? merge(theirs) : open(theirs)
}

const blank = { session: null, account: null, dungeon: null, pending: null, edits: 0, saved: 0, isAnew: false, invite: null, nonce: null }

class Failure extends Error {
  constructor(status, message) { super(message); this.status = status }
}

// The account of the player, and the dungeons on it, as this device knows them. The game plays in `storage`, where one of
// the dungeons is. All else is asked of the `server`. `onReplace` hears when another dungeon came into the storage. The game
// must then start anew, and nothing that it still stores counts.
export class Cloud {
  #base
  #isClosed = false
  #syncing = null

  constructor({ storage, server, seller, fetch = (...args) => globalThis.fetch(...args), onReplace = () => {}, onEdit = () => {} }) {
    this.#base = storage
    Object.assign(this, { server, seller, fetch, onReplace, onEdit, dungeons: [] })
    const change = act => (key, ...value) => {
      if (this.#isClosed) return
      storage[act](key, ...value)
      if (!DUNGEON_KEYS.includes(key)) return
      this.#update({ edits: this.#state.edits + 1 })
      this.onEdit()
    }
    this.storage = { getItem: key => storage.getItem(key), setItem: change('setItem'), removeItem: change('removeItem') }
  }

  get #state() { return { ...blank, ...JSON.parse(this.#base.getItem(ACCOUNT_KEY) ?? '{}') } }
  #update(change) { this.#base.setItem(ACCOUNT_KEY, JSON.stringify({ ...this.#state, ...change })) }

  get account() { return this.#state.account }
  get isSignedIn() { return !!this.#state.session }
  get isPaid() { return !!this.account?.isPaid }
  get hasFullGame() { return !this.server || this.isPaid }
  get hasInvite() { return !!this.#state.invite }
  get dungeon() { return this.#state.dungeon }
  get isDirty() { const { edits, saved, pending } = this.#state; return edits !== saved || !!pending }

  // Changes the dungeon into something else by `act`, which what the server has is not to be added to.
  startAnew(act) {
    act()
    this.#update({ isAnew: true })
  }

  // Takes in what the address of the page brings: an invitation, or a session after signing in.
  // Returns { address, wantsToBuy, hasPaid }, with the `address` that is left without them.
  arrive(address) {
    const url = new URL(address)
    const brought = new URLSearchParams(url.hash.slice(1))
    const invite = url.searchParams.get('invite')
    const hasPaid = url.searchParams.has('bought')
    if (invite) this.#update({ invite })
    const isOurs = brought.has('session') && !!this.#state.nonce && brought.get('nonce') === this.#state.nonce
    if (isOurs) this.#update({ session: brought.get('session'), nonce: null })
    for (const name of ['invite', 'bought']) url.searchParams.delete(name)
    if (brought.has('session')) url.hash = ''
    return { address: url.href, wantsToBuy: isOurs && brought.has('buy'), hasPaid }
  }

  // Where to go to sign in. The answer only counts on the device that asked.
  signInAt(provider, { wantsToBuy = false } = {}) {
    const nonce = crypto.randomUUID()
    this.#update({ nonce })
    const { invite } = this.#state
    return `${this.server}/signin/${provider}?${new URLSearchParams({ nonce, ...(invite && { invite }), ...(wantsToBuy && { buy: '1' }) })}`
  }

  async #ask(method, path, { body } = {}) {
    const { session } = this.#state
    const response = await this.fetch(`${this.server}${path}`, { method, body, headers: session ? { authorization: `Bearer ${session}` } : {} })
    if (response.ok) return response
    if (response.status === 401) this.#update({ session: null, account: null })
    throw new Failure(response.status, (await response.json().catch(() => null))?.error ?? 'the server failed')
  }

  async offer() { return (await this.#ask('GET', `/offer/${this.seller}`)).json() }
  async checkoutAt() { return (await (await this.#ask('POST', `/checkout/${this.seller}`)).json()).url }

  // Brings the device and the server together. Those who ask while that goes on wait for it, and then for another round.
  sync() {
    const turn = (this.#syncing ?? Promise.resolve()).catch(() => {}).then(() => this.#sync())
    this.#syncing = turn
    return turn
  }

  async #sync() {
    for (let tries = 0; tries < TRIES && this.isSignedIn && !this.#isClosed; tries++) {
      await this.#look()
      if (!this.isPaid) return
      const { dungeon } = this
      const step = plan({ dungeon, isDirty: this.isDirty, isEmpty: !positionsIn(this.#base) }, this.dungeons)
      if (step.act === 'rest') return
      if (step.act === 'open' && await this.#open(step.id)) return
      if (step.act === 'merge') await this.#merge(step.id)
      if (step.act === 'fork') this.#update({ dungeon: { id: crypto.randomUUID(), name: this.#nameFor(dungeon), base: null }, pending: null })
      if (['push', 'fork'].includes(step.act) && await this.#push()) return
    }
  }

  // Learns of the account and its dungeons.
  async #look() {
    const { account, dungeons } = await (await this.#ask('GET', '/account')).json()
    this.dungeons = dungeons
    this.#update({ account, invite: null })
    const { dungeon, pending, isAnew } = this.#state
    const theirs = dungeon && dungeons.find(({ id }) => id === dungeon.id)
    if (theirs) {
      // An answer that was lost on its way.
      const isPending = pending && theirs.revision === pending.revision
      this.#update({ dungeon: { ...dungeon, name: theirs.name, ...(isPending && { base: pending.revision }), ...(isAnew && { base: theirs.revision }) }, ...(isPending && { saved: pending.edits, pending: null }) })
    }
  }

  #nameFor(dungeon) {
    const taken = this.dungeons.map(({ name }) => name)
    const free = make => { for (let n = 1; ; n++) if (!taken.includes(make(n))) return make(n) }
    return dungeon ? free(n => (n === 1 ? dungeon.name : `${dungeon.name.slice(0, 36)} ${n}`)) : free(n => `Dungeon ${n}`)
  }

  // Tells whether the server took the dungeon.
  async #push() {
    const { dungeon: { id, name, base }, edits } = this.#state
    const revision = crypto.randomUUID()
    const body = await packDungeon(this.#base)
    if (this.#state.edits !== edits) return false
    this.#update({ pending: { revision, edits } })
    try {
      await this.#ask('PUT', `/dungeons/${id}?${new URLSearchParams({ revision, name, ...(base && { base }) })}`, { body })
    } catch (error) {
      if (error.status !== 409) throw error
      this.#update({ pending: null })
      // What the server refuses to make anew is of no use as a base.
      if (base === null) throw new Error('there is no space for another dungeon', { cause: error })
      return false
    }
    this.#update({ dungeon: { ...this.dungeon, base: revision }, pending: null, saved: edits, isAnew: false })
    return this.#state.edits === edits
  }

  // A dungeon on the server, as { saved, dungeon }.
  async #fetch(id) {
    const response = await this.#ask('GET', `/dungeons/${id}`)
    const { name } = this.dungeons.find(dungeon => dungeon.id === id)
    return { saved: await unpackDungeon(await response.arrayBuffer()), dungeon: { id, name, base: response.headers.get('x-revision') } }
  }

  // Brings a dungeon from the server, unless this device changes its own meanwhile. Tells whether it did.
  async #open(id) {
    const { edits } = this.#state
    const { saved, dungeon } = await this.#fetch(id)
    if (this.#state.edits !== edits) return false
    this.#replace(saved, dungeon)
    return true
  }

  // Adds a dungeon from the server to the one here. The server has yet to learn of the outcome.
  async #merge(id) {
    const { saved, dungeon } = await this.#fetch(id)
    this.#replace(merged(savedIn(this.#base, DUNGEON_KEYS), saved), dungeon, { isDirty: true })
  }

  #replace(saved, dungeon, { isDirty = false } = {}) {
    replaceDungeon(this.#base, saved)
    const edits = this.#state.edits + 1
    this.#update({ dungeon, pending: null, edits, saved: isDirty ? edits - 1 : edits, isAnew: false })
    this.onReplace()
  }

  // Lets nothing more be stored by a game that is about to start anew.
  close() { this.#isClosed = true }

  // Makes sure that the server has all of this dungeon, before another takes its place.
  async #leave() {
    await this.sync()
    if (this.isDirty || !this.isPaid) throw new Error('the dungeon here is not saved yet')
  }

  async open(id) {
    await this.#leave()
    if (id !== this.dungeon.id && !await this.#open(id)) throw new Error('the dungeon here has changed meanwhile')
  }

  async create(name) {
    await this.#leave()
    this.#replace({}, { id: crypto.randomUUID(), name, base: null })
  }

  async rename(name) {
    await this.#leave()
    await this.#ask('PATCH', `/dungeons/${this.dungeon.id}`, { body: JSON.stringify({ name }) })
    this.#update({ dungeon: { ...this.dungeon, name } })
  }

  // Deletes the dungeon here, for good. Another takes its place.
  async remove() {
    await this.#leave()
    await this.#ask('DELETE', `/dungeons/${this.dungeon.id}`)
    this.#replace({}, null)
  }

  // The dungeon stays on this device, and is still the same one if its owner comes back.
  async signOut() {
    if (this.isPaid) await this.#leave()
    await this.#ask('POST', '/signout')
    this.#update({ session: null, account: null })
  }

  async deleteAccount() {
    await this.#ask('DELETE', '/account')
    this.#update({ session: null, account: null, dungeon: null, pending: null })
  }
}
