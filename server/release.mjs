// Usage: node server/release.mjs
// Releases the server, and sets up Stripe for it, as far as server/.keys has the keys.
import { execFileSync } from 'node:child_process'
import { SERVER } from '../shop.js'
import { givenKeys, keepMade, madeKeys } from './keys.mjs'
import { newToken } from './store.js'
import { setUp } from './stripesetup.mjs'

const wrangler = (args, input) => execFileSync('npx', ['--no-install', 'wrangler', ...args], {
  cwd: import.meta.dirname, input, stdio: [input === undefined ? 'inherit' : 'pipe', 'inherit', 'inherit'],
})

const { given, missing } = givenKeys()
const made = { adminToken: newToken(), ...madeKeys() }
keepMade(made)
if (given.STRIPE_KEY) {
  made.hook = await setUp({ key: given.STRIPE_KEY, hook: `${SERVER}/sales/stripe`, known: made.hook })
  keepMade(made)
}
wrangler(['d1', 'migrations', 'apply', 'chess-dungeon', '--remote'])
wrangler(['deploy'])
wrangler(['secret', 'bulk'], JSON.stringify({ ...given, ADMIN_TOKEN: made.adminToken, ...(made.hook && { STRIPE_WEBHOOK_SECRET: made.hook.secret }) }))
if (missing.length) console.log(`The game cannot be sold yet. Fill in server/.keys: ${missing.join(', ')}`)
