import { call, currentPrice, EVENTS, LOOKUP_KEY, VERSION } from './stripe.js'

export const PRICE = { amount: 499, currency: 'usd' }
// A video game that is downloaded, with permanent rights.
const TAX_CODE = 'txcd_10201000'

async function setPrice({ amount, currency }, options) {
  const before = await currentPrice(options)
  if (before?.unit_amount === amount && before.currency === currency) return
  const product = before?.product ?? (await call('products', { ...options, form: { name: 'Chess Dungeon: the full game', tax_code: TAX_CODE } })).id
  await call('prices', { ...options, form: {
    product, unit_amount: amount, currency, tax_behavior: 'inclusive', lookup_key: LOOKUP_KEY, transfer_lookup_key: true,
  } })
}

async function setHook(url, known, options) {
  const { data } = await call('webhook_endpoints?limit=100', options)
  const ours = data.filter(hook => hook.url === url)
  const isRight = hook => hook.id === known?.id && hook.api_version === VERSION && EVENTS.every(event => hook.enabled_events.includes(event))
  if (ours.length === 1 && isRight(ours[0])) return known
  const events = Object.fromEntries(EVENTS.map((event, i) => [`enabled_events[${i}]`, event]))
  const { id, secret } = await call('webhook_endpoints', { ...options, form: { url, api_version: VERSION, ...events } })
  for (const old of ours) await call(`webhook_endpoints/${old.id}`, { ...options, method: 'DELETE' })
  return { id, secret }
}

// Makes Stripe sell the full game at `price`, and tell the address `hook` of the sales. Returns the { id, secret } of that hook. They are
// `known` from the last time, as Stripe tells a secret only once.
export async function setUp({ key, hook, known = null, price = PRICE, fetch = globalThis.fetch }) {
  const options = { key, fetch }
  await setPrice(price, options)
  return setHook(hook, known, options)
}
