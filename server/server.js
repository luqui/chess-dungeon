import { askToSignIn, providersIn, whoIs } from './signin.js'
import { Store } from './store.js'
import { checkout, eventIn, isSame, meaningOf, priceOf } from './stripe.js'

export const MOST_BYTES = 1_500_000
const ID = /^[\w-]{1,64}$/

class Refusal extends Error {
  constructor(status, message) { super(message); this.status = status }
}
const need = (condition, status, message) => { if (!condition) throw new Refusal(status, message) }

const json = (value, status = 200) => Response.json(value, { status })
const done = () => new Response(null, { status: 204 })
const redirect = location => new Response(null, { status: 302, headers: { location } })
const bearerOf = request => request.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1] ?? ''
const nameIn = text => {
  const name = typeof text === 'string' ? text.trim() : ''
  need(name && name.length <= 40, 400, 'a name has 1 to 40 letters')
  return name
}

// The server of the full game: accounts, who has paid, and their dungeons. `env` has the settings and secrets that are listed in
// server/wrangler.toml. The game is at `env.GAME_URL`, the only place that people are sent to and that may read the answers.
export function createServer({ db, env, fetch = globalThis.fetch, now = Date.now, providers = providersIn(env) }) {
  const store = new Store(db, now)
  const stripe = { key: env.STRIPE_KEY, fetch: (...args) => fetch(...args) }
  let price = null

  async function accountOf(request) {
    const account = await store.account(bearerOf(request))
    need(account, 401, 'sign in first')
    return account
  }
  async function payerOf(request) {
    const account = await accountOf(request)
    need(account.isPaid, 402, 'this takes the full game')
    return account
  }
  const needAdmin = request => need(env.ADMIN_TOKEN && isSame(env.ADMIN_TOKEN, bearerOf(request)), 401, 'only for the maker of the game')
  const providerOf = name => {
    need(Object.hasOwn(providers, name), 404, 'there is no such way to sign in')
    return providers[name]
  }
  const backTo = (url, name) => `${url.origin}/signin/${name}/callback`

  const routes = {
    async 'GET /offer'() {
      price ??= await priceOf(env.STRIPE_PRICE, stripe)
      return json({ price, providers: Object.keys(providers) })
    },

    async 'GET /signin/:id'({ url, id }) {
      const provider = providerOf(id)
      const [nonce, invite] = ['nonce', 'invite'].map(name => url.searchParams.get(name))
      need(ID.test(nonce ?? '') && (invite === null || ID.test(invite)), 400, 'the sign-in is malformed')
      const state = await store.beginSignIn({ nonce, invite, wantsToBuy: url.searchParams.has('buy') })
      return redirect(askToSignIn(provider, { state, back: backTo(url, id) }))
    },
    async 'GET /signin/:id/callback'({ url, id }) {
      const provider = providerOf(id)
      const signIn = await store.endSignIn(url.searchParams.get('state') ?? '')
      const code = url.searchParams.get('code')
      if (!signIn || !code) return redirect(env.GAME_URL)
      const who = await whoIs(id, provider, { code, back: backTo(url, id), fetch: stripe.fetch, now: now() })
      const session = await store.open(who)
      if (signIn.invite) await store.redeem(who.id, signIn.invite)
      return redirect(`${env.GAME_URL}#${new URLSearchParams({ session, nonce: signIn.nonce, ...(signIn.wantsToBuy && { buy: '1' }) })}`)
    },
    async 'POST /signout'({ request }) {
      await store.close(bearerOf(request))
      return done()
    },

    async 'GET /account'({ request }) {
      const account = await accountOf(request)
      return json({ account, dungeons: account.isPaid ? await store.dungeons(account.id) : [] })
    },
    async 'DELETE /account'({ request }) {
      await store.deleteAccount((await accountOf(request)).id)
      return done()
    },

    async 'POST /checkout'({ request }) {
      const { id, email, isPaid } = await accountOf(request)
      need(!isPaid, 409, 'this account has the full game')
      return json({ url: await checkout({ price: env.STRIPE_PRICE, account: id, email, game: env.GAME_URL }, stripe) })
    },
    async 'POST /stripe'({ request }) {
      const event = await eventIn(await request.text(), request.headers.get('stripe-signature'), env.STRIPE_WEBHOOK_SECRET, now())
      need(event, 400, 'this is not from Stripe')
      const meaning = meaningOf(event)
      if (meaning?.paid) await store.unlock(meaning.paid, meaning.source)
      if (meaning?.refunded) await store.revoke(meaning.refunded)
      return done()
    },

    async 'GET /dungeons/:id'({ request, id }) {
      const dungeon = await store.dungeon((await payerOf(request)).id, id)
      need(dungeon, 404, 'there is no such dungeon')
      return new Response(dungeon.saved, { headers: { 'content-type': 'application/octet-stream', 'x-revision': dungeon.revision } })
    },
    async 'PUT /dungeons/:id'({ request, url, id }) {
      const account = await payerOf(request)
      const [base, revision, name] = ['base', 'revision', 'name'].map(part => url.searchParams.get(part))
      need(ID.test(revision ?? ''), 400, 'the revision is malformed')
      need(Number(request.headers.get('content-length') ?? 0) <= MOST_BYTES, 413, 'the dungeon is too large')
      const saved = new Uint8Array(await request.arrayBuffer())
      need(saved.length && saved.length <= MOST_BYTES, 413, 'the dungeon is empty or too large')
      need(await store.save(account.id, id, { base, revision, name: nameIn(name), saved }), 409, 'the dungeon has changed since')
      return done()
    },
    async 'PATCH /dungeons/:id'({ request, id }) {
      const account = await payerOf(request)
      await store.rename(account.id, id, nameIn((await request.json().catch(() => null))?.name))
      return done()
    },
    async 'DELETE /dungeons/:id'({ request, id }) {
      await store.deleteDungeon((await payerOf(request)).id, id)
      return done()
    },

    async 'POST /invites'({ request }) {
      needAdmin(request)
      const code = await store.invite(String((await request.json()).note ?? ''))
      return json({ url: `${env.GAME_URL}?invite=${code}` })
    },
    async 'GET /invites'({ request }) {
      needAdmin(request)
      return json(await store.invites())
    },
  }

  async function answer(request) {
    const url = new URL(request.url)
    const [, area, id, ...rest] = url.pathname.split('/')
    const route = routes[`${request.method} /${[area, ...(id === undefined ? [] : [':id']), ...rest].join('/')}`]
    need(route && (id === undefined || ID.test(id)), 404, 'there is nothing here')
    return route({ request, url, id })
  }

  const allowed = {
    'access-control-allow-origin': new URL(env.GAME_URL).origin, 'access-control-expose-headers': 'x-revision',
    'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE', 'access-control-allow-headers': 'authorization, content-type',
    'access-control-max-age': '86400', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
  }
  return async function serve(request) {
    const response = request.method === 'OPTIONS' ? done() : await answer(request).catch(error => {
      if (!(error instanceof Refusal)) console.error(error)
      return json({ error: error instanceof Refusal ? error.message : 'the server failed' }, error.status ?? 500)
    })
    for (const [name, value] of Object.entries(allowed)) response.headers.set(name, value)
    return response
  }
}
