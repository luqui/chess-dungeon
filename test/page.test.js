import test, { after, before, describe } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { mkdirSync } from 'node:fs'
import { serve } from '../build/serve.mjs'
import { chromium } from '../apps/node_modules/playwright/index.mjs'
import { memoryStorage } from './fixture.js'
import { HINTS } from '../hints.js'
import { GOAL, Quest } from '../quest.js'
import { hints } from '../voice.js'
import { walker } from './walker.js'

const SIZES = [[320, 568], [360, 740], [440, 956], [768, 1024], [1280, 800], [1920, 1080], [740, 360]]
const RECORD = 'Best haul yet'
const NEWS = {
  none: null,
  home: { title: '12 elos brought home', tone: 'good', badges: [RECORD], detail: 'Through the portal, at +2.5.' },
  died: { title: '12 elos dropped', tone: 'bad', badges: [], detail: 'After 13. Nbxd4 in the Nimzowitsch-Larsen Attack.' },
}
// Where pictures of the pages go, if anywhere.
const { PICTURES } = process.env

const lootOf = (count, name = 'elo') => Array.from({ length: count }, (_, i) => `${name} #${i}`)

// What a browser has stored of someone who has played so many games on each side.
function played(games) {
  const storage = memoryStorage()
  for (const color of ['w', 'b']) {
    if (games) walker(33, games, { color, storage, longest: 16, wander: 0.1 })
    const quest = new Quest(storage)
    quest.state.purse.push(...lootOf(Math.min(games, Math.floor((GOAL - 1) / 2)), color))
    quest.goHome()
  }
  return storage.entries()
}

// What it has stored of someone who is on a trip as White, with some elos.
function onTrip() {
  const storage = memoryStorage(Object.fromEntries(played(3)))
  const quest = new Quest(storage)
  quest.setOut('w')
  quest.state.purse.push(...lootOf(7, 'trip'))
  quest.save()
  return storage.entries()
}

let site
let browser
before(async () => {
  site = await serve(fileURLToPath(new URL('..', import.meta.url)))
  browser = await chromium.launch()
})
after(async () => {
  await browser?.close()
  site?.close()
})

describe('the page', { concurrency: true }, () => {
  for (const games of [0, 3, 60]) test(`the town fits on any screen after ${games} games`, async () => {
    const context = await browser.newContext({ deviceScaleFactor: PICTURES ? 2 : 1 })
    await context.addInitScript(entries => entries.forEach(entry => localStorage.setItem(...entry)), played(games))
    const page = await context.newPage()
    await page.goto(site.url)
    await page.locator('#town:not([hidden])').waitFor()
    for (const [width, height] of SIZES) for (const [name, news] of Object.entries(NEWS)) {
      await page.setViewportSize({ width, height })
      await page.evaluate(async ({ news, loot }) => {
        const { drawNews } = await import('./townview.js')
        drawNews(document.getElementById('news'), news, loot)
        for (const note of document.querySelectorAll('.gate .note')) note.textContent = news?.tone === 'bad' ? '12 elos to pick up after 13. Nbxd4' : ''
        document.getAnimations().forEach(animation => animation.finish())
        for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
      }, { news, loot: lootOf(12) })
      const at = `${games} games, ${width}x${height}, news: ${name}`
      if (PICTURES) {
        mkdirSync(PICTURES, { recursive: true })
        await page.screenshot({ path: `${PICTURES}/${at.replace(/\W+/g, '-')}.png` })
      }
      const { excess, outside, maps } = await page.evaluate(() => {
        const { scrollWidth, scrollHeight } = document.documentElement
        const isOutside = element => {
          const { left, top, right, bottom, width } = element.getBoundingClientRect()
          const gate = element.closest('.gate')?.getBoundingClientRect()
          return width && (left < 0 || top < 0 || right > innerWidth || bottom > Math.min(innerHeight, gate?.bottom ?? Infinity) + 0.5)
        }
        return {
          excess: [scrollWidth - innerWidth, scrollHeight - innerHeight],
          outside: [...document.querySelectorAll('#town *')].filter(isOutside).map(element => element.className || element.tagName),
          maps: [...document.querySelectorAll('.gate .view')].map(view => view.clientHeight),
        }
      })
      assert.deepEqual(excess.map(px => Math.max(0, px)), [0, 0], `${at}: scrolls`)
      assert.deepEqual(outside, [], at)
      assert.ok(Math.min(...maps) >= 60, `${at}: maps are ${maps} high`)
    }
    await context.close()
  })

  test('each hint points at what it is about, on any screen', async () => {
    const context = await browser.newContext({ deviceScaleFactor: PICTURES ? 2 : 1, reducedMotion: 'reduce' })
    await context.addInitScript(([entries, met]) => {
      entries.forEach(entry => localStorage.setItem(...entry))
      localStorage.setItem('openings-hints', met)
    }, [onTrip(), JSON.stringify(HINTS)])
    const visitAll = async ([width, height]) => {
      const page = await context.newPage()
      await page.setViewportSize({ width, height })
      await page.goto(site.url)
      await page.locator('body.dungeon:not(.thinking)').waitFor()
      for (const id of HINTS) {
        const found = await page.evaluate(async ([id, text]) => {
          const { SUBJECTS, showHint } = await import('./hintview.js')
          const [town, play] = ['town', 'play'].map(name => document.getElementById(name))
          town.hidden = !(play.hidden = id === 'death')
          // What only shows when the matter comes up.
          document.getElementById('duel').hidden = id !== 'battle'
          document.getElementById('portal').hidden = id !== 'portal'
          document.getElementById('clearing').hidden = id === 'battle'
          document.body.classList.toggle('duel', id === 'battle')
          document.querySelector('.gate[data-color="w"] .note').textContent = '12 elos to pick up after 3. Bc4'
          for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
          const { left, top, right, bottom } = document.querySelector('#clearing').getBoundingClientRect()
          const inHall = { left: left + 8, top: top + 8, right: left + 40, bottom: Math.min(bottom, top + 48) }
          const about = { trip: { color: 'w', history: [{ uci: 'c7c5' }] }, hallsView: { wayBack: inHall, wayToLoot: inHall } }
          const dialog = document.getElementById('hint')
          const read = showHint(dialog, text, () => SUBJECTS[id](about))
          const sides = ({ left, top, right, bottom }) => ({ left, top, right, bottom })
          const pointer = dialog.querySelector('.pointer')
          window.finish = () => { dialog.close(); return read }
          const subject = SUBJECTS[id](about)
          return { subject: subject && sides(subject), card: sides(dialog.querySelector('form').getBoundingClientRect()), arrow: pointer.hasAttribute('hidden') ? null : sides(pointer.getBoundingClientRect()) }
        }, [id, hints[id]])
        const at = `${id}, ${width}x${height}`
        if (PICTURES) await page.screenshot({ path: `${PICTURES}/hint-${id}-${width}x${height}.png` })
        await page.evaluate(() => window.finish())
        const { subject, card, arrow } = found
        assert.ok(subject && arrow, `${at}: ${JSON.stringify(found)}`)
        assert.ok(card.left >= 0 && card.top >= 0 && card.right <= width && card.bottom <= height, `${at}: the card is in view`)
        const apart = (a, b) => Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom)
        assert.ok(apart(card, subject) > 0, `${at}: the card covers it`)
        assert.ok(apart(arrow, subject) >= 0 && apart(arrow, subject) < 10, `${at}: the arrow is at ${JSON.stringify(found)}`)
        assert.ok(apart(arrow, card) >= -2 && apart(arrow, card) < 10, `${at}: the arrow comes from the card`)
      }
    }
    await Promise.all(SIZES.map(visitAll))
    await context.close()
  })
})
