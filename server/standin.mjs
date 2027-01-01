// The server on this machine, with stand-ins for its database, for Google and for Stripe.
import { readFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { createServer } from './server.js'
import { providersIn } from './signin.js'
import { signed } from './stripe.js'
import { setUp } from './stripesetup.mjs'

const migrations = new URL('migrations/', import.meta.url)
const statements = readdirSync(migrations).sort().flatMap(name => readFileSync(new URL(name, migrations), 'utf8').replace(/^--.*$/gm, '').split(';'))
  .map(sql => sql.trim()).filter(Boolean)
export async function migrate(run) { for (const sql of statements) await run(sql) }

// SQLite with the interface of D1.
export function database() {
  const sqlite = new DatabaseSync(':memory:')
  for (const sql of statements) sqlite.exec(sql)
  return {
    prepare: sql => ({
      bind: (...values) => ({
        first: async () => sqlite.prepare(sql).get(...values) ?? null,
        all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
        run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } }),
      }),
    }),
  }
}

// Answers as Stripe does, as far as the game asks it, with what it holds in `stripe`. The checkout page is at `url`/pay.
export function pretendStripe(url) {
  const stripe = { products: [], prices: [], hooks: [] }
  let count = 0
  const add = (list, kind, thing) => {
    list.push({ id: `${kind}_${++count}`, ...thing })
    return list.at(-1)
  }
  const answers = {
    'GET prices': ({ query }) => ({ data: stripe.prices.filter(price => price.lookup_key === query.get('lookup_keys[]')) }),
    'POST prices': ({ form: { transfer_lookup_key: _, unit_amount: amount, ...price } }) => {
      for (const other of stripe.prices) if (other.lookup_key === price.lookup_key) other.lookup_key = null
      return add(stripe.prices, 'price', { ...price, unit_amount: Number(amount) })
    },
    'POST products': ({ form }) => add(stripe.products, 'prod', form),
    'GET webhook_endpoints': () => ({ data: stripe.hooks }),
    'POST webhook_endpoints': ({ form: { url, api_version, ...events } }) =>
      ({ ...add(stripe.hooks, 'we', { url, api_version, enabled_events: Object.values(events) }), secret: 'whsec' }),
    'DELETE webhook_endpoints': ({ id }) => {
      stripe.hooks = stripe.hooks.filter(hook => hook.id !== id)
      return { id, deleted: true }
    },
    'POST checkout': ({ form }) => ({ url: `${url}/pay?${new URLSearchParams({ account: form.client_reference_id, back: form.success_url })}` }),
  }
  const fetch = async (address, { method, body }) => {
    const { pathname, searchParams: query } = new URL(address)
    const [area, id] = pathname.split('/').slice(2)
    return Response.json(answers[`${method} ${area}`]({ query, id, form: Object.fromEntries(new URLSearchParams(body)) }))
  }
  return { stripe, fetch }
}

// `serve` answers requests. Whoever signs in is `person`. The checkout page is at `url`/pay, and pays at once.
export function standIn({ url, gameUrl, db = database(), now = Date.now }) {
  const env = {
    GAME_URL: gameUrl, ADMIN_TOKEN: 'admin', STRIPE_KEY: 'sk', STRIPE_WEBHOOK_SECRET: 'whsec',
    GOOGLE_CLIENT_ID: 'us', GOOGLE_CLIENT_SECRET: 'secret',
  }
  const it = { person: 'ann', env, claims: {}, payments: 0, asked: [] }
  const token = person => `.${Buffer.from(JSON.stringify({
    aud: 'us', iss: 'https://accounts.google.com', sub: person, email: `${person}@example.com`, exp: now() / 1000 + 60, ...it.claims,
  })).toString('base64url')}.`
  const stripe = pretendStripe(url)
  let isSetUp = null
  const fetch = async (address, options = {}) => {
    const { body } = options
    const form = new URLSearchParams(body)
    it.asked.push({ address, form })
    if (address.startsWith('https://oauth2.googleapis.com/')) return Response.json({ id_token: token(form.get('code')) })
    await (isSetUp ??= setUp({ key: env.STRIPE_KEY, hook: `${url}/sales/stripe`, fetch: stripe.fetch }))
    return stripe.fetch(address, options)
  }
  const { google } = providersIn(env)
  const serve = createServer({ db, env, fetch, now, providers: { google: { ...google, authorize: `${url}/google-page` } } })

  it.tell = async (type, object, signature = null) => {
    const body = JSON.stringify({ type, data: { object } })
    return serve(new Request(`${url}/sales/stripe`, { method: 'POST', body, headers: { 'stripe-signature': signature ?? await signed(body, 'whsec', now()) } }))
  }
  it.pay = account => it.tell('checkout.session.completed', { client_reference_id: account, payment_status: 'paid', payment_intent: `pi_${++it.payments}` })
  it.serve = async request => {
    const { pathname, searchParams: asked } = new URL(request.url)
    const go = location => new Response(null, { status: 302, headers: { location } })
    if (pathname.endsWith('/google-page')) return go(`${asked.get('redirect_uri')}?${new URLSearchParams({ state: asked.get('state'), code: it.person })}`)
    if (pathname.endsWith('/pay')) {
      await it.pay(asked.get('account'))
      return go(asked.get('back'))
    }
    return serve(request)
  }
  return it
}
