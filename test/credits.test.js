import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { CREDITS, LICENSE } from '../credits.js'

const root = new URL('../', import.meta.url)
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '--deduplicate'], { cwd: root, encoding: 'utf8' }).trim().split('\n')
  .filter(file => { try { return readFileSync(new URL(file, root)) } catch { return false } })
const read = file => readFileSync(new URL(file, root), 'utf8')
const covers = path => file => (path.endsWith('/') ? file.startsWith(path) : file === path)

// Those that allow a game under AGPL-3.0 to be sold, and its source to be published. All but the first ask for their text to go along.
const FREE = ['CC0-1.0', 'MIT', 'BSD-2-Clause', 'OFL-1.1', 'GPL-2.0-or-later', 'GPL-3.0-only', 'AGPL-3.0-only']
const isWrittenHere = file => !/^(vendor|fonts|build\/eco)\/|^book\.json$/.test(file) && /\.(js|mjs|json|webmanifest|css|html|py|rs|toml|lock|sh|sql)$|(^|\/)(Makefile|LICENSE\.txt|privacy\.txt|\.gitignore|pre-commit)$/.test(file)

test('all that was not written here is credited, under a licence that lets the game be sold and published', () => {
  const credited = CREDITS.flatMap(({ files }) => files)
  assert.deepEqual(files.filter(file => !isWrittenHere(file) && !credited.some(path => covers(path)(file))), [])
  assert.deepEqual(credited.filter(path => !files.some(covers(path))), [])
  for (const { title, license, source, text } of CREDITS) {
    assert.ok(FREE.includes(license), `${title}: ${license}`)
    assert.ok(license === LICENSE || source, `${title} has no source`)
    assert.ok(license === 'CC0-1.0' || license === LICENSE || files.includes(text), `${title} lacks the text of its licence`)
  }
})

test('no file says that it may not be sold', () => {
  const pattern = /non-?commercial|\bby-nc\b/i
  const texts = files.filter(file => /\.(svg|js|mjs|css|md|txt|html)$/.test(file) && file !== 'test/credits.test.js')
    .filter(file => file !== 'LICENSE.txt' && !CREDITS.some(({ text }) => text === file))
  assert.deepEqual(texts.filter(file => pattern.test(read(file))), [])
})

test('the licence of the game goes along with it', () => {
  assert.equal(JSON.parse(read('package.json')).license, LICENSE)
  assert.match(read('LICENSE.txt'), /GNU AFFERO GENERAL PUBLIC LICENSE\s+Version 3/)
})
