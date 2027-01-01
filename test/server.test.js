import { after, before, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { MOST_BYTES } from '../server/server.js'
import { appleSecret } from '../server/signin.js'
import { MOST_DUNGEONS, SESSION_MS, SIGN_IN_MS } from '../server/store.js'
import { signed, stripeSeller } from '../server/stripe.js'
import { PRICE, setUp } from '../server/stripesetup.mjs'
import { database, migrate, pretendStripe, standIn } from '../server/standin.mjs'
import { getPlatformProxy } from '../server/node_modules/wrangler/wrangler-dist/cli.js'

const url = 'https://server.test'
const gameUrl = 'https://game.test/chess/'

let db
function open() {
  let time = Date.UTC(2027, 0, 1)
  const it = standIn({ url, gameUrl, db, now: () => time })
  const ask = (method, path, { session, body } = {}) =>
    it.serve(new Request(`${url}${path}`, { method, body, headers: session ? { authorization: `Bearer ${session}` } : {} }))
  // Follows the redirects of a sign-in, up to the game.
  const signIn = async (person, query = '') => {
    it.person = person
    let at = `${url}/signin/google?nonce=n1${query}`
    while (at.startsWith(url)) at = (await it.serve(new Request(at))).headers.get('location')
    assert.ok(at.startsWith(gameUrl), at)
    return Object.fromEntries(new URLSearchParams(new URL(at).hash.slice(1)))
  }
  const enter = async (person, query) => (await signIn(person, query)).session
  const account = async session => (await (await ask('GET', '/account', { session })).json()).account
  const invite = async () => new URL((await (await ask('POST', '/invites', { session: 'admin', body: '{"note":"for a friend"}' })).json()).url).searchParams.get('invite')
  const save = (session, id, { base, revision, name = 'Mine', saved = 'saved' }) =>
    ask('PUT', `/dungeons/${id}?${new URLSearchParams({ revision, name, ...(base && { base }) })}`, { session, body: saved })
  const payer = async person => {
    const session = await enter(person)
    await it.pay(`google:${person}`)
    return session
  }
  return { ...it, it, ask, signIn, enter, account, invite, save, payer, wait: ms => { time += ms } }
}

const databases = {
  SQLite: async () => ({ fresh: async () => database(), close() {} }),
  async D1() {
    const { env: { DB }, dispose } = await getPlatformProxy({ configPath: fileURLToPath(new URL('../server/wrangler.toml', import.meta.url)), persist: false })
    await migrate(sql => DB.prepare(sql).run())
    const fresh = async () => {
      await DB.batch(['accounts', 'invites', 'signins', 'revoked'].map(table => DB.prepare(`DELETE FROM ${table}`)))
      return DB
    }
    return { fresh, close: dispose }
  },
}

for (const [name, start] of Object.entries(databases)) describe(`the server on ${name}`, () => {
  let source
  before(async () => { source = await start() })
  beforeEach(async () => { db = await source.fresh() })
  after(() => source.close())

  test('whoever signs in gets a session that ends, and that carries what the game asked for', async () => {
    const { signIn, account, ask, wait } = open()
    const { session, ...rest } = await signIn('ann', '&buy')
    assert.deepEqual(rest, { nonce: 'n1', buy: '1' })
    assert.deepEqual(await account(session), { id: 'google:ann', email: 'ann@example.com', isPaid: false })
    const other = (await signIn('ann')).session
    await ask('POST', '/signout', { session })
    assert.equal((await ask('GET', '/account', { session })).status, 401)
    assert.equal((await account(other)).id, 'google:ann')
    wait(SESSION_MS)
    assert.equal((await ask('GET', '/account', { session: other })).status, 401)
  })

  test('a sign-in works once, for a while, and only with a token for this game', async () => {
    const { it, serve, wait } = open()
    const begin = async () => (await serve(new Request((await serve(new Request(`${url}/signin/google?nonce=n`))).headers.get('location')))).headers.get('location')
    const end = async at => { const { status, headers } = await serve(new Request(at)); return [status, headers.get('location')?.includes('session') ?? false] }
    const once = await begin()
    assert.deepEqual([await end(once), await end(once)], [[302, true], [302, false]])
    const late = await begin()
    wait(SIGN_IN_MS)
    assert.deepEqual(await end(late), [302, false])
    const { error } = console
    console.error = () => {}
    for (const claims of [{ aud: 'them' }, { iss: 'https://evil.test' }, { sub: '' }, { exp: 1 }]) {
      it.claims = claims
      assert.deepEqual(await end(await begin()), [500, false], JSON.stringify(claims))
    }
    console.error = error
  })

  test('the full game comes with a payment and goes with its refund', async () => {
    const { it, enter, account, ask, tell } = open()
    const session = await enter('ann')
    const { url: page } = await (await ask('POST', '/checkout/stripe', { session })).json()
    const { form } = it.asked.at(-1)
    assert.deepEqual([form.get('client_reference_id'), form.get('managed_payments[enabled]'), form.get('mode')], ['google:ann', 'true', 'payment'])
    await it.serve(new Request(page))
    assert.equal((await account(session)).isPaid, true)
    assert.equal((await ask('POST', '/checkout/stripe', { session })).status, 409, 'nobody pays twice')
    await tell('charge.refunded', { payment_intent: 'pi_1', refunded: false })
    assert.equal((await account(session)).isPaid, true, 'a part of it was refunded')
    await tell('charge.refunded', { payment_intent: 'pi_1', refunded: true })
    assert.equal((await account(session)).isPaid, false)
  })

  test('a payment that was taken back stays so, in whatever order and however often Stripe tells of it', async () => {
    const { enter, account, tell } = open()
    const session = await enter('ann')
    const pay = intent => ['checkout.session.completed', { client_reference_id: 'google:ann', payment_status: 'paid', payment_intent: intent }]
    const refund = intent => ['charge.refunded', { payment_intent: intent, refunded: true }]
    const dispute = (intent, status) => ['charge.dispute.closed', { payment_intent: intent, status }]
    for (const [i, [messages, isPaid]] of [
      [[pay, pay], true], [[pay, refund], false], [[refund, pay], false], [[pay, refund, pay], false],
      [[pay, n => dispute(n, 'won')], true], [[pay, n => dispute(n, 'lost')], false], [[n => dispute(n, 'lost'), pay], false],
    ].entries()) {
      for (const message of messages) assert.equal((await tell(...message(`pi_${i}`))).status, 204)
      assert.equal((await account(session)).isPaid, isPaid, `case ${i}`)
      await tell(...refund(`pi_${i}`))
    }
    await tell(...pay('pi_again'))
    assert.equal((await account(session)).isPaid, true, 'another payment counts')
  })

  test('a game can only be bought from a seller that there is', async () => {
    const { enter, ask } = open()
    const session = await enter('ann')
    assert.deepEqual((await (await ask('GET', '/offer/stripe')).json()).price, PRICE)
    for (const [method, area] of [['GET', 'offer'], ['POST', 'checkout'], ['POST', 'sales']]) {
      for (const seller of ['steam', 'constructor']) assert.equal((await ask(method, `/${area}/${seller}`, { session })).status, 404)
    }
  })

  test('only Stripe can tell of a payment, and only of one that was made', async () => {
    const { enter, account, tell } = open()
    const session = await enter('ann')
    const paid = { client_reference_id: 'google:ann', payment_status: 'paid', payment_intent: 'pi_9' }
    const body = JSON.stringify({ type: 'checkout.session.completed', data: { object: paid } })
    const now = Date.UTC(2027, 0, 1)
    const early = await signed(body, 'whsec', now - 3_600_000)
    for (const signature of ['x', 't=1,v1=', await signed(body, 'other', now), early]) assert.equal((await tell('checkout.session.completed', paid, signature)).status, 400)
    await tell('checkout.session.completed', { ...paid, payment_status: 'unpaid' })
    assert.equal((await account(session)).isPaid, false)
    await tell('checkout.session.async_payment_succeeded', paid)
    assert.equal((await account(session)).isPaid, true)
    assert.equal((await tell('checkout.session.completed', { ...paid, client_reference_id: 'google:gone' })).status, 204)
  })

  test('an invitation gives one account the full game, and is not spent on one that has it', async () => {
    const { enter, account, invite, payer, ask } = open()
    const code = await invite()
    const paidBefore = await payer('ann')
    await enter('ann', `&invite=${code}`)
    const friend = await enter('ben', `&invite=${code}`)
    const other = await enter('cat', `&invite=${code}`)
    await enter('ben', `&invite=${code}`)
    assert.deepEqual(await Promise.all([paidBefore, friend, other].map(async s => (await account(s)).isPaid)), [true, true, false])
    assert.equal((await account(await enter('dan', '&invite=WRONG'))).isPaid, false)
    assert.deepEqual(await (await ask('GET', '/invites', { session: 'admin' })).json(), [{ code, note: 'for a friend', usedBy: 'ben@example.com' }])
    for (const method of ['GET', 'POST']) for (const session of [undefined, friend, 'admi']) {
      assert.equal((await ask(method, '/invites', { session, ...(method === 'POST' && { body: '{}' }) })).status, 401)
    }
  })

  test('a dungeon only changes from the revision that a device knows, and asking twice does no harm', async () => {
    const { payer, save, ask } = open()
    const session = await payer('ann')
    const read = async () => { const r = await ask('GET', '/dungeons/d1', { session }); return [r.headers.get('x-revision'), await r.text()] }
    const steps = [
      [{ revision: 'r1', saved: 'one' }, 204, 'one'], [{ revision: 'r1', saved: 'one' }, 204, 'one'], [{ revision: 'r2', saved: 'two' }, 409, 'one'],
      [{ base: 'r1', revision: 'r2', saved: 'two' }, 204, 'two'], [{ base: 'r1', revision: 'r2', saved: 'two' }, 204, 'two'], [{ base: 'r1', revision: 'r3', saved: 'three' }, 409, 'two'],
    ]
    for (const [change, status, holds] of steps) assert.deepEqual([(await save(session, 'd1', change)).status, (await read())[1]], [status, holds])
    await ask('PATCH', '/dungeons/d1', { session, body: '{"name":" Sicilian "}' })
    assert.deepEqual((await (await ask('GET', '/account', { session })).json()).dungeons, [{ id: 'd1', name: 'Sicilian', revision: 'r2' }])
    await ask('DELETE', '/dungeons/d1', { session })
    assert.equal((await save(session, 'd1', { base: 'r2', revision: 'r3' })).status, 409, 'a deleted dungeon does not come back')
  })

  test('nobody reaches the dungeons of others, nor any without the full game', async () => {
    const { payer, enter, save, ask } = open()
    const [ann, ben, cat] = [await payer('ann'), await payer('ben'), await enter('cat')]
    await save(ann, 'd1', { revision: 'r1' })
    assert.equal((await ask('GET', '/dungeons/d1', { session: ben })).status, 404)
    await ask('DELETE', '/dungeons/d1', { session: ben })
    assert.equal((await save(ben, 'd1', { base: 'r1', revision: 'r2' })).status, 409)
    assert.equal((await ask('GET', '/dungeons/d1', { session: ann })).status, 200)
    for (const [session, status] of [[cat, 402], [undefined, 401]]) {
      assert.deepEqual([(await save(session, 'd2', { revision: 'r' })).status, (await ask('GET', '/dungeons/d1', { session })).status], [status, status])
    }
  })

  test('there is a limit to what an account can store', async () => {
    const { payer, save } = open()
    const session = await payer('ann')
    assert.equal((await save(session, 'big', { revision: 'r', saved: 'x'.repeat(MOST_BYTES + 1) })).status, 413)
    assert.equal((await save(session, 'long', { revision: 'r', name: 'x'.repeat(41) })).status, 400)
    const all = []
    for (let i = 0; i <= MOST_DUNGEONS; i++) all.push((await save(session, `d${i}`, { revision: 'r' })).status)
    assert.deepEqual(all, [...Array(MOST_DUNGEONS).fill(204), 409])
  })

  test('an account that is deleted takes everything with it', async () => {
    const { payer, save, ask, enter } = open()
    const session = await payer('ann')
    await save(session, 'd1', { revision: 'r1' })
    assert.equal((await ask('DELETE', '/account', { session })).status, 204)
    assert.equal((await ask('GET', '/account', { session })).status, 401)
    const { account, dungeons } = await (await ask('GET', '/account', { session: await enter('ann') })).json()
    assert.deepEqual([account.isPaid, dungeons], [false, []])
  })

  test('only the game may read the answers', async () => {
    const { serve, ask } = open()
    for (const response of [await serve(new Request(`${url}/account`, { method: 'OPTIONS' })), await ask('GET', '/account'), await ask('GET', '/nothing/here/at/all')]) {
      assert.equal(response.headers.get('access-control-allow-origin'), 'https://game.test')
    }
  })
})

test('setting up Stripe brings it to what the game needs, and then changes nothing more', async () => {
  const { stripe, fetch } = pretendStripe(url)
  const at = { key: 'sk', hook: `${url}/sales/stripe`, fetch }
  const priceNow = () => stripeSeller({ STRIPE_KEY: 'sk' }, { fetch }).price()
  const first = await setUp(at)
  assert.deepEqual(await priceNow(), PRICE)
  assert.deepEqual(stripe.prices.map(price => price.tax_behavior), ['inclusive'], 'the price on the page is all there is to pay')
  const before = structuredClone(stripe)
  assert.deepEqual(await setUp({ ...at, known: first }), first)
  assert.deepEqual(stripe, before)

  const dearer = { ...PRICE, amount: PRICE.amount + 100 }
  await setUp({ ...at, known: first, price: dearer })
  assert.deepEqual(await priceNow(), dearer)
  assert.equal(stripe.products.length, 1)

  const other = await setUp({ ...at, known: { id: 'we_of_another_mode', secret: 'x' } })
  assert.deepEqual(stripe.hooks.map(({ id }) => id), [other.id], 'a hook whose secret is lost is made anew')
})

test('Apple gets a statement that its key has signed', async () => {
  const { privateKey, publicKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(await crypto.subtle.exportKey('pkcs8', privateKey)).toString('base64')}\n-----END PRIVATE KEY-----`
  const now = Date.UTC(2027, 0, 1)
  const [head, body, signature] = (await appleSecret({ APPLE_CLIENT_ID: 'web', APPLE_TEAM_ID: 'team', APPLE_KEY_ID: 'key', APPLE_KEY: pem }, now)).split('.')
  const read = part => JSON.parse(Buffer.from(part, 'base64url'))
  assert.deepEqual(read(head), { alg: 'ES256', kid: 'key' })
  assert.deepEqual(read(body), { iss: 'team', iat: now / 1000, exp: now / 1000 + 300, aud: 'https://appleid.apple.com', sub: 'web' })
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, publicKey, Buffer.from(signature, 'base64url'), Buffer.from(`${head}.${body}`)))
})
