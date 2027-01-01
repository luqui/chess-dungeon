// The secrets of the server, in two files that only this machine has: `.keys` with what other companies gave out, which is written by
// hand, and `.made.json` with what was made here.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

const [keys, made] = ['.keys', '.made.json'].map(name => new URL(name, import.meta.url))
const NEEDED = ['STRIPE_KEY', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET']
const write = (file, text) => writeFileSync(file, text, { mode: 0o600 })

export function givenKeys() {
  if (!existsSync(keys)) write(keys, NEEDED.map(name => `${name}=\n`).join(''))
  const given = Object.fromEntries(Object.entries(parseEnv(readFileSync(keys, 'utf8'))).filter(([, value]) => value))
  return { given, missing: NEEDED.filter(name => !given[name]) }
}
export const madeKeys = () => (existsSync(made) ? JSON.parse(readFileSync(made, 'utf8')) : {})
export const keepMade = value => write(made, JSON.stringify(value, null, 2))
