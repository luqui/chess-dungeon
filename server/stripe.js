import { isSame } from './same.js'

const API = 'https://api.stripe.com/v1'
export const VERSION = '2026-12-16.endive'
const TOLERANCE_S = 300

export async function call(path, { key, fetch, form, method = form ? 'POST' : 'GET' }) {
  const response = await fetch(`${API}/${path}`, {
    method,
    headers: { authorization: `Bearer ${key}`, 'stripe-version': VERSION, ...(form && { 'content-type': 'application/x-www-form-urlencoded' }) },
    ...(form && { body: new URLSearchParams(form).toString() }),
  })
  const answer = await response.json()
  if (!response.ok) throw new Error(`Stripe: ${answer.error?.message ?? response.status}`)
  return answer
}

// The price at Stripe that the full game is sold at, which server/stripesetup.mjs puts there.
export const LOOKUP_KEY = 'full-game'
export const currentPrice = async options => (await call(`prices?${new URLSearchParams({ 'lookup_keys[]': LOOKUP_KEY })}`, options)).data[0]

const hmac = async (secret, text) => {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, '0')).join('')
}
export const signed = async (text, secret, now) => `t=${Math.floor(now / 1000)},v1=${await hmac(secret, `${Math.floor(now / 1000)}.${text}`)}`

// The event in a message from Stripe, or null if it is not from there.
export async function eventIn(text, signature, secret, now) {
  const parts = (signature ?? '').split(',').map(part => part.split('='))
  const time = parts.find(([name]) => name === 't')?.[1]
  if (!time || Math.abs(now / 1000 - Number(time)) > TOLERANCE_S) return null
  const right = await hmac(secret, `${time}.${text}`)
  return parts.some(([name, value]) => name === 'v1' && isSame(right, value ?? '')) ? JSON.parse(text) : null
}

const payment = ({ id, payment_status: status, payment_intent: intent, client_reference_id: account }) =>
  status === 'paid' && account && { source: `stripe:${intent ?? id}`, account, isPaid: true }
const undone = (intent, isUndone) => isUndone && intent && { source: `stripe:${intent}`, isPaid: false }

// What the events that the server listens to tell of a sale, if anything.
const MEANINGS = {
  'checkout.session.completed': payment,
  'checkout.session.async_payment_succeeded': payment,
  'charge.refunded': ({ payment_intent: intent, refunded }) => undone(intent, refunded),
  'charge.dispute.closed': ({ payment_intent: intent, status }) => undone(intent, status === 'lost'),
}
export const EVENTS = Object.keys(MEANINGS)

// Sells on a page of Stripe, which is the seller there and sees to the taxes.
export function stripeSeller({ STRIPE_KEY: key, STRIPE_WEBHOOK_SECRET: secret, GAME_URL: game }, { fetch, now }) {
  const options = { key, fetch }
  let current = null
  const price = async () => {
    current ??= await currentPrice(options)
    if (!current) throw new Error('Stripe has no price for the full game')
    return current
  }
  return {
    async price() {
      const { unit_amount: amount, currency } = await price()
      return { amount, currency }
    },
    async checkout({ id, email }) {
      const { url } = await call('checkout/sessions', { ...options, form: {
        mode: 'payment', 'line_items[0][price]': (await price()).id, 'line_items[0][quantity]': '1', 'managed_payments[enabled]': 'true',
        client_reference_id: id, success_url: `${game}?bought`, cancel_url: game, ...(email && { customer_email: email }),
      } })
      return url
    },
    async sales(request) {
      const event = await eventIn(await request.text(), request.headers.get('stripe-signature'), secret, now())
      if (!event) return null
      const sale = Object.hasOwn(MEANINGS, event.type) && MEANINGS[event.type](event.data.object)
      return sale ? [sale] : []
    },
  }
}
