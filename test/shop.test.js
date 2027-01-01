// The way from the limit to the full game, in a browser.
import test, { after, before, describe } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { chromium } from '../apps/node_modules/playwright/index.mjs'
import { play } from '../server/play.mjs'
import { Quest } from '../quest.js'
import { FREE_POSITIONS } from '../shop.js'
import { memoryStorage } from './fixture.js'

const { PICTURES } = process.env
let site
let browser
before(async () => {
  site = await play()
  browser = await chromium.launch()
})
after(async () => {
  await browser?.close()
  site?.close()
})

function explored(count, away = null) {
  const storage = memoryStorage()
  const quest = new Quest(storage)
  for (let i = 0; i < count; i++) quest.side('w').rooms[`room ${i}`] = { cleared: true }
  if (away) quest.setOut(away)
  quest.save()
  return storage.entries()
}

// A device of someone, who explored as much before the first visit.
async function visit(entries, { path = '', size = { width: 390, height: 844 } } = {}) {
  const context = await browser.newContext({ viewport: size })
  await context.addInitScript(entries => {
    if (localStorage.length) return
    for (const entry of entries) localStorage.setItem(...entry)
    localStorage.setItem('seeded', '1')
  }, entries)
  const page = await context.newPage()
  page.on('pageerror', error => { throw error })
  await page.goto(site.url + path)
  await page.locator('#town:not([hidden]), body.dungeon').first().waitFor()
  const picture = async name => {
    if (!PICTURES) return
    mkdirSync(PICTURES, { recursive: true })
    await page.screenshot({ path: `${PICTURES}/shop-${name}.png` })
  }
  const gate = page.locator('.gate[data-color="w"]')
  const rooms = () => page.evaluate(async () => (await import('./progress.js')).positionsIn(localStorage))
  return { context, page, gate, picture, rooms, shop: page.locator('#shop'), openMenu: () => page.locator('.menu:visible').click() }
}

describe('the shop', () => {
  test('below the limit, or on a trip that began there, the game goes on', async () => {
    for (const [entries, action] of [[explored(FREE_POSITIONS - 1), 'Set out'], [explored(FREE_POSITIONS, 'w'), null]]) {
      const { context, page, gate } = await visit(entries)
      if (action) {
        assert.equal(await gate.locator('.action').textContent(), action)
        await gate.click()
      }
      await page.locator('body.dungeon:not(.thinking)').waitFor()
      await context.close()
    }
  })

  test('at the limit the player can sign in, pay and go on, and has the dungeon on another device', async () => {
    site.server.person = 'ann'
    const { context, page, gate, shop, picture, openMenu, rooms } = await visit(explored(FREE_POSITIONS))
    assert.equal(await gate.locator('.action').textContent(), 'Unlock')
    await picture('gate')
    await gate.click()
    await shop.locator('.choices button').waitFor()
    assert.match(await shop.textContent(), /1,000 positions.*\$4\.99/s)
    await picture('offer')
    await shop.getByRole('button', { name: 'Continue with Google' }).click()
    await shop.getByText('The full game is yours').waitFor()
    assert.equal(page.url(), site.url)
    await picture('thanks')
    await shop.getByRole('button', { name: 'Close' }).click()
    assert.equal(await gate.locator('.action').textContent(), 'Set out')
    await openMenu()
    assert.equal(await page.locator('#levels').isVisible(), true)
    await page.locator('#full-game').scrollIntoViewIfNeeded()
    await picture('settings')

    const other = await visit([])
    await other.openMenu()
    assert.equal(await other.page.locator('#levels').isVisible(), false, 'only the full game lets the player pick a level')
    await other.page.locator('#full-game .get').click()
    await other.shop.getByRole('button', { name: 'Continue with Google' }).click()
    await other.page.waitForFunction(() => localStorage.getItem('openings-account')?.includes('"isPaid":true'))
    await other.gate.locator('.action').getByText('Set out').waitFor()
    assert.equal(await other.rooms(), FREE_POSITIONS)
    assert.equal(await other.shop.isVisible(), false, 'nobody is asked to pay twice')

    page.once('dialog', dialog => dialog.accept('Sicilian'))
    await Promise.all([page.waitForEvent('load'), page.locator('#full-game .new').click()])
    await page.locator('#town:not([hidden])').waitFor()
    assert.equal(await rooms(), 0)
    await openMenu()
    assert.deepEqual(await page.locator('.dungeons option').allTextContents(), ['Dungeon 1', 'Sicilian'])
    await Promise.all([page.waitForEvent('load'), page.locator('.dungeons').selectOption({ label: 'Dungeon 1' })])
    await page.locator('#town:not([hidden])').waitFor()
    assert.equal(await rooms(), FREE_POSITIONS)
    await openMenu()
    await Promise.all([page.waitForEvent('load'), page.locator('#put-on-level').selectOption('3')])
    await page.locator('#town:not([hidden])').getByText(/Level 3/).first().waitFor()
    await openMenu()
    await page.locator('#full-game .sign-out').click()
    await page.locator('#levels').waitFor({ state: 'hidden' })
    await Promise.all([context.close(), other.context.close()])
  })

  test('an invited friend meets the limit too, but only has to sign in', async () => {
    site.server.person = 'ben'
    const answer = await fetch(`${site.shop}/invites`, { method: 'POST', headers: { authorization: 'Bearer admin' }, body: '{}' })
    const { search } = new URL((await answer.json()).url)
    const { context, page, gate, shop, picture } = await visit(explored(FREE_POSITIONS), { path: search })
    assert.equal(page.url(), site.url)
    await page.reload()
    await gate.click()
    await shop.locator('.choices button').waitFor()
    assert.match(await shop.textContent(), /invitation covers the price.*pay nothing/i)
    assert.doesNotMatch(await shop.textContent(), /\$|buy/i)
    await picture('invited')
    await shop.getByRole('button', { name: 'Continue with Google' }).click()
    await gate.locator('.action').getByText('Set out').waitFor()
    await context.close()
  })

  test('the town tells how much is left, and leads to the shop, until the full game is there', async () => {
    site.server.person = 'cat'
    const { context, page, gate, shop, openMenu } = await visit(explored(FREE_POSITIONS - 100))
    const [trial, left] = [page.locator('#trial'), page.locator('#trial .left')]
    assert.equal(await left.textContent(), '100 free positions left')
    await gate.click()
    await page.locator('body.dungeon:not(.thinking)').waitFor()
    assert.equal(await trial.isVisible(), false)
    for (const square of ['e2', 'e4']) await page.locator(`#board .square[data-square="${square}"]`).click({ force: true })
    await page.locator('#moves').getByText(/1\. e4 \S+/).waitFor()
    await page.locator('body.dungeon:not(.thinking)').waitFor()
    await openMenu()
    await page.locator('#to-town').click()
    assert.equal(await left.textContent(), '98 free positions left')
    await trial.getByRole('button').click()
    await shop.getByRole('button', { name: 'Continue with Google' }).click()
    await shop.getByText('The full game is yours').waitFor()
    await page.waitForFunction(() => document.querySelector('#trial').hidden)
    await context.close()
  })

  test('the shop, and what is left, fit on any screen', async () => {
    await Promise.all([[320, 568], [390, 844], [740, 360], [1280, 800]].map(async ([width, height]) => {
      const at = `${width}x${height}`
      const { context, page, shop, picture } = await visit(explored(1), { size: { width, height } })
      const excess = part => page.evaluate(part => {
        const { scrollWidth, clientWidth, scrollHeight, clientHeight } = document.querySelector(part)
        return [scrollWidth - clientWidth, scrollHeight - clientHeight]
      }, part)
      const places = await page.evaluate(() => [...document.querySelectorAll('#town > header > *')].map(e => { const { left, right } = e.getBoundingClientRect(); return [left, right] }))
      places.slice(1).forEach(([left], i) => assert.ok(left >= places[i][1] + (i ? 0 : 8), `${at}: the header is too full: ${places}`))
      assert.deepEqual([await excess('html'), await excess('#town')], [[0, 0], [0, 0]], at)
      await picture(`town-${at}`)
      await page.locator('#trial button').click()
      await shop.locator('.choices button').waitFor()
      assert.deepEqual([await excess('html'), await excess('#shop')], [[0, 0], [0, 0]], at)
      await context.close()
    }))
  })
})
