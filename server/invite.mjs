// Usage: node server/invite.mjs [NOTE]
// Makes a link that gives one friend the full game, and lists all of those so far.
import { SERVER as server } from '../shop.js'
import { madeKeys } from './keys.mjs'

const { adminToken: token } = madeKeys()
if (!token) throw new Error('release the server first, with `make server`')

async function ask(options) {
  const response = await fetch(`${server}/invites`, { headers: { authorization: `Bearer ${token}` }, ...options })
  if (!response.ok) throw new Error(`the server answered ${response.status}: ${await response.text()}`)
  return response.json()
}
const note = process.argv[2] ?? ''
const { url } = await ask({ method: 'POST', body: JSON.stringify({ note }) })
for (const { note, code, usedBy } of await ask()) console.log(`${code}  ${note || '-'}  ${usedBy === null ? 'not used yet' : `used by ${usedBy || 'someone'}`}`)
console.log(url)
