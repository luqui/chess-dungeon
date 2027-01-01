import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path/posix'
import { shipped } from '../build/shipped.mjs'
import { CREDITS } from '../credits.js'

const files = shipped()
const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')

// The files that a page, a script or a stylesheet names. Workers and fetched files are named from the page.
function namedIn(file) {
  const found = (pattern, base) => [...read(file).matchAll(pattern)].map(([, path]) => normalize(join(base, path)))
  if (file.endsWith('.html')) return found(/(?:href|src)="(?!https?:|#)([^"]+)"/g, dirname(file))
  if (file.endsWith('.css')) return found(/url\(["']?(?!data:|#)([^"')]+)/g, dirname(file))
  if (!/\.m?js$/.test(file) || file.startsWith('vendor/stockfish/') || file.startsWith('vendor/onnxruntime/')) return []
  return [...found(/^(?:import|export)\b(?:[^'"]*?\bfrom)?\s*['"](\.[^'"]+)['"]/gm, dirname(file)), ...found(/(?:(?:new Worker|fetch)\(|^ +(?=\S+: \d+,$))['`]([^'`#$]+)['`#]/gm, '.')]
}

test('a release has every file that the game names, and none from outside of it', () => {
  const reached = new Set()
  const missing = []
  const visit = (file, from) => {
    if (reached.has(file)) return
    reached.add(file)
    if (files.includes(file)) namedIn(file).forEach(next => visit(next, file))
    else missing.push(`${file}, named in ${from}`)
  }
  visit('index.html', 'the release')
  assert.deepEqual(missing, [])
  assert.ok(reached.has('maia.js') && reached.has('vendor/maia/maia3-5m.onnx'), 'workers are followed')
  assert.deepEqual(files.filter(file => /^[^/]+\.js$/.test(file) && !reached.has(file)), [], 'no script is left over')
})

test('a release has the licence of the game and those of its parts', () => {
  assert.deepEqual(['LICENSE.txt', ...CREDITS.flatMap(({ text }) => text ?? [])].filter(file => !files.includes(file)), [])
})

test('the name of each file in a release has an extension, without which the apps serve the page instead', () => {
  assert.deepEqual(files.filter(file => !/\.[^/]+$/.test(file)), [])
})
