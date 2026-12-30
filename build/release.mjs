// Usage: node build/release.mjs OUT [SOUNDS]
// Makes the folder OUT hold the game and nothing else, with the sounds of the repository SOUNDS laid over it.
import { execFileSync } from 'node:child_process'
import { cpSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { shipped } from './shipped.mjs'

const [out, sounds] = process.argv.slice(2)
const root = resolve(import.meta.dirname, '..')
if (!out) throw new Error('usage: release.mjs OUT [SOUNDS]')
rmSync(join(root, out), { recursive: true, force: true })
for (const file of shipped()) cpSync(join(root, file), join(root, out, file))
if (sounds) execFileSync(join(root, sounds, 'lay-over.sh'), [join(root, out)], { stdio: 'inherit' })
