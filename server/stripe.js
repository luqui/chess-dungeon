const API = 'https://api.stripe.com/v1'
const VERSION = '2026-12-16.endive'
const TOLERANCE_S = 300

async function call(path, { key, fetch, form }) {
  const response = await fetch(`${API}/${path}`, {
    method: form ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${key}`, 'stripe-version': VERSION, ...(form && { 'content-type': 'application/x-www-form-urlencoded' }) },
    ...(form && { body: new URLSearchParams(form).toString() }),
  })
  const answer = await response.json()
  if (!response.ok) throw new Error(`Stripe: ${answer.error?.message ?? response.status}`)
  return answer
}

// What the full game costs, as { amount, currency }, in the smallest unit of the currency.
export async function priceOf(price, options) {
  const { unit_amount: amount, currency } = await call(`prices/${encodeURIComponent(price)}`, options)
  return { amount, currency }
}

// The page where an account pays. Stripe is the seller there, and sees to the taxes.
export async function checkout({ price, account, email, game }, options) {
  const { url } = await call('checkout/sessions', { ...options, form: {
    mode: 'payment', 'line_items[0][price]': price, 'line_items[0][quantity]': '1', 'managed_payments[enabled]': 'true',
    client_reference_id: account, success_url: `${game}?bought`, cancel_url: game, ...(email && { customer_email: email }),
  } })
  return url
}

const hmac = async (secret, text) => {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, '0')).join('')
}
export const signed = async (text, secret, now) => `t=${Math.floor(now / 1000)},v1=${await hmac(secret, `${Math.floor(now / 1000)}.${text}`)}`

export function isSame(a, b) {
  let difference = a.length ^ b.length
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1))
  return difference === 0
}

// The event in a message from Stripe, or null if it is not from there.
export async function eventIn(text, signature, secret, now) {
  const parts = (signature ?? '').split(',').map(part => part.split('='))
  const time = parts.find(([name]) => name === 't')?.[1]
  if (!time || Math.abs(now / 1000 - Number(time)) > TOLERANCE_S) return null
  const right = await hmac(secret, `${time}.${text}`)
  return parts.some(([name, value]) => name === 'v1' && isSame(right, value ?? '')) ? JSON.parse(text) : null
}

const PAID = ['checkout.session.completed', 'checkout.session.async_payment_succeeded']

// What an event means, as { paid: account, source }, { refunded: source } or null.
export function meaningOf({ type, data: { object } }) {
  if (PAID.includes(type) && object.payment_status === 'paid' && object.client_reference_id) {
    return { paid: object.client_reference_id, source: `stripe:${object.payment_intent}` }
  }
  return type === 'charge.refunded' && object.refunded ? { refunded: `stripe:${object.payment_intent}` } : null
}
