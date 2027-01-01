// All that the server keeps, in a database with the interface of Cloudflare's D1.
const DAY_MS = 86_400_000
export const SESSION_MS = 365 * DAY_MS
export const SIGN_IN_MS = 600_000
export const MOST_DUNGEONS = 50

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const randomBytes = count => crypto.getRandomValues(new Uint8Array(count))
const hex = bytes => [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('')
export const newToken = () => hex(randomBytes(32))
const newCode = () => Array.from(randomBytes(16), byte => ALPHABET[byte % ALPHABET.length]).join('')
const hashOf = async token => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))

export class Store {
  constructor(db, now = Date.now) { Object.assign(this, { db, now }) }

  #ask(sql, ...values) { return this.db.prepare(sql).bind(...values) }
  async #change(sql, ...values) { return (await this.#ask(sql, ...values).run()).meta.changes > 0 }

  async beginSignIn({ nonce, invite, wantsToBuy }) {
    const state = newToken()
    for (const table of ['signins', 'sessions']) await this.#change(`DELETE FROM ${table} WHERE expires <= ?`, this.now())
    await this.#change('INSERT INTO signins VALUES (?, ?, ?, ?, ?)', state, nonce, invite, Number(wantsToBuy), this.now() + SIGN_IN_MS)
    return state
  }

  // A sign-in that is under way, which this ends, or null.
  async endSignIn(state) {
    const row = await this.#ask('DELETE FROM signins WHERE state = ? AND expires > ? RETURNING *', state, this.now()).first()
    return row && { nonce: row.nonce, invite: row.invite, wantsToBuy: !!row.wants_to_buy }
  }

  // Lets someone in, whose account this makes if it has to. Returns the token of the session.
  async open({ id, email }) {
    const token = newToken()
    await this.#change('INSERT INTO accounts VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET email = excluded.email', id, email, this.now())
    await this.#change('INSERT INTO sessions VALUES (?, ?, ?)', await hashOf(token), id, this.now() + SESSION_MS)
    return token
  }

  async close(token) { await this.#change('DELETE FROM sessions WHERE token_hash = ?', await hashOf(token)) }

  // The account of a session as { id, email, isPaid }, or null.
  async account(token) {
    const row = await this.#ask(
      `SELECT id, email, EXISTS (SELECT 1 FROM unlocks WHERE account = accounts.id) AS paid
       FROM accounts JOIN sessions ON account = id WHERE token_hash = ? AND expires > ?`, await hashOf(token), this.now()).first()
    return row && { id: row.id, email: row.email, isPaid: !!row.paid }
  }

  async deleteAccount(id) { await this.#change('DELETE FROM accounts WHERE id = ?', id) }

  // Takes in what a seller tells of a sale. It unlocks the full game for the first account that it is given for, until it is taken back.
  async record({ source, account, isPaid }) {
    if (isPaid) {
      await this.#change(
        `INSERT INTO unlocks SELECT ?, id, ? FROM accounts WHERE id = ? AND NOT EXISTS (SELECT 1 FROM revoked WHERE source = ?)
         ON CONFLICT DO NOTHING`, source, this.now(), account, source)
    } else {
      await this.#change('INSERT INTO revoked VALUES (?) ON CONFLICT DO NOTHING', source)
      await this.#change('DELETE FROM unlocks WHERE source = ?', source)
    }
  }

  async invite(note) {
    const code = newCode()
    await this.#change('INSERT INTO invites VALUES (?, ?, ?)', code, note, this.now())
    return code
  }
  async invites() {
    const { results } = await this.#ask(
      `SELECT code, note, email AS usedBy FROM invites LEFT JOIN unlocks ON source = 'invite:' || code
       LEFT JOIN accounts ON accounts.id = unlocks.account ORDER BY invites.created`).all()
    return results
  }
  // Spends an invitation on an account that needs one.
  async redeem(account, code) {
    await this.#change(
      `INSERT INTO unlocks SELECT 'invite:' || code, ?, ? FROM invites
       WHERE code = ? AND NOT EXISTS (SELECT 1 FROM unlocks WHERE account = ?) ON CONFLICT DO NOTHING`, account, this.now(), code, account)
  }

  // The dungeons of an account, as { id, name, revision }, the latest first.
  async dungeons(account) {
    return (await this.#ask('SELECT id, name, revision FROM dungeons WHERE account = ? ORDER BY updated DESC, id', account).all()).results
  }

  async dungeon(account, id) {
    const row = await this.#ask('SELECT revision, saved FROM dungeons WHERE account = ? AND id = ?', account, id).first()
    return row && { revision: row.revision, saved: new Uint8Array(row.saved) }
  }

  // Replaces the revision `base` of a dungeon by another, or makes one where `base` is null. Tells whether
  // the dungeon has that revision now, which is so too if the same was asked before.
  async save(account, id, { base, revision, name, saved }) {
    if (base === null) {
      await this.#change(
        `INSERT INTO dungeons SELECT ?, ?, ?, ?, ?, ? WHERE (SELECT count(*) FROM dungeons WHERE account = ?) < ${MOST_DUNGEONS}
         ON CONFLICT DO NOTHING`, account, id, name, revision, this.now(), saved, account)
    } else {
      await this.#change('UPDATE dungeons SET revision = ?, updated = ?, saved = ? WHERE account = ? AND id = ? AND revision = ?',
        revision, this.now(), saved, account, id, base)
    }
    return !!await this.#ask('SELECT 1 FROM dungeons WHERE account = ? AND id = ? AND revision = ?', account, id, revision).first()
  }

  async rename(account, id, name) { await this.#change('UPDATE dungeons SET name = ? WHERE account = ? AND id = ?', name, account, id) }
  async deleteDungeon(account, id) { await this.#change('DELETE FROM dungeons WHERE account = ? AND id = ?', account, id) }
}
