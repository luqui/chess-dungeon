// Usage: node apps/screenshots.mjs OUT
// Plays the game in `dist/web` at the sizes that the stores ask for, and takes pictures.
import { createServer } from 'node:http'
import { mkdirSync, readFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { chromium } from 'playwright'

const SIZES = {
  iphone: { width: 440, height: 956, scale: 3 },
  ipad: { width: 1032, height: 1376, scale: 2 },
  android: { width: 360, height: 800, scale: 3 },
}
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.json': 'application/json' }
const LEVEL = 4
// Good against most replies.
const LINE = ['e2e4', 'g1f3', 'd2d4']

const out = resolve(process.argv[2])
const game = resolve(import.meta.dirname, '../dist/web')
const server = createServer((request, response) => {
  const path = join(game, new URL(request.url, 'http://game').pathname.replace(/\/$/, '/index.html'))
  try {
    const content = readFileSync(path)
    response.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(content)
  } catch { response.writeHead(404).end() }
})
await new Promise(ready => server.listen(0, '127.0.0.1', ready))
const url = `http://127.0.0.1:${server.address().port}/`
const browser = await chromium.launch()

async function shoot([device, { width, height, scale }]) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale, hasTouch: true, isMobile: true })
  const picture = async name => {
    await page.waitForTimeout(1500)
    await page.screenshot({ path: join(out, device, `${name}.png`) })
  }
  const settle = () => page.waitForTimeout(3000)
  const play = async move => {
    for (const square of [move.slice(0, 2), move.slice(2)]) {
      await page.locator(`#board .square[data-square="${square}"]`).click({ force: true })
    }
    await settle()
  }
  mkdirSync(join(out, device), { recursive: true })
  await page.goto(url)
  await page.locator('#guide button.primary').click()
  await page.locator('#town .menu').click()
  await Promise.all([page.waitForEvent('load'), page.locator('#put-on-level').selectOption(String(LEVEL))])
  if (await page.locator('#guide').evaluate(guide => guide.open)) await page.locator('#guide button.primary').click()
  await picture('1-town')
  await page.locator('.gate[data-color="w"]').click()
  await settle()
  await play(LINE[0])
  await picture('2-first-hall')
  for (const move of LINE.slice(1)) await play(move)
  await picture('3-deeper')
  await page.close()
}

try {
  await Promise.all(Object.entries(SIZES).map(shoot))
} finally {
  await browser.close()
  server.close()
}
