import test, { after, before, describe } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { mkdirSync } from 'node:fs'
import { serve } from '../build/serve.mjs'
import { chromium } from '../apps/node_modules/playwright/index.mjs'
import { memoryStorage } from './fixture.js'
import { winPercent } from '../book.js'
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
const DUELS = {
  opening: { side: 'b', before: -20, evals: [620], hold: 150, held: 0 },
  slight: { side: 'w', before: -20, evals: [160], hold: 70, held: 0 },
  sunk: { side: 'w', before: -30, evals: [300, 280, 290, 60, 40], hold: 150, held: 2, isSunk: true },
  behind: { side: 'b', before: -500, evals: [-150, -140, -390], hold: -260, held: 1, isSunk: true },
  mate: { side: 'w', before: 0, evals: [400, 100000], hold: 150, held: 1, done: true },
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
  test('the splash stays until the engines can answer, and lets the player try again if they do not come', async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const page = await context.newPage()
    let meet
    const asked = new Promise(resolve => { meet = resolve })
    await page.route('**/*.onnx', meet)
    await page.goto(site.url)
    const held = await asked
    const [splash, town] = [page.locator('#splash'), page.locator('#town')]
    await page.waitForFunction(() => document.querySelector('#splash progress').value > 0.7)
    assert.deepEqual([await splash.isVisible(), await town.isVisible()], [true, false])
    if (PICTURES) await page.screenshot({ path: `${PICTURES}/splash.png` })
    await held.abort()
    await page.unroute('**/*.onnx')
    await splash.getByRole('button', { name: 'Try again' }).click()
    await town.waitFor()
    assert.equal(await splash.isVisible(), false)
    const later = []
    page.on('request', request => later.push(request.url()))
    await page.locator('.gate[data-color="w"]').click()
    await page.locator('body.dungeon:not(.thinking)').waitFor()
    for (const square of ['e2', 'e4']) await page.locator(`#board .square[data-square="${square}"]`).click({ force: true })
    await page.locator('#moves').getByText(/1\. e4 \S+/).waitFor()
    assert.deepEqual(later.filter(url => /onnx|wasm|book/.test(url)), [], 'nothing large is left to get')
    await context.close()
  })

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
  test('a battle has its bar, and the arrows in the middle below it, on any screen', async () => {
    const context = await browser.newContext({ deviceScaleFactor: PICTURES ? 2 : 1, reducedMotion: 'reduce' })
    await context.addInitScript(([entries, met]) => {
      entries.forEach(entry => localStorage.setItem(...entry))
      localStorage.setItem('openings-hints', met)
    }, [onTrip(), JSON.stringify(HINTS)])
    const page = await context.newPage()
    await page.goto(site.url)
    await page.locator('body.dungeon:not(.thinking)').waitFor()
    for (const [width, height] of SIZES) for (const [name, duel] of Object.entries(DUELS)) {
      await page.setViewportSize({ width, height })
      const places = await page.evaluate(async duel => {
        const { drawDuel } = await import('./duelview.js')
        // The page draws itself anew when its size changes.
        for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
        document.body.classList.add('duel', 'stepping')
        document.getElementById('clearing').hidden = true
        document.getElementById('duel').hidden = false
        drawDuel(document.getElementById('duel'), { moves: 6, ...duel })
        return ['#panel', '#duel', '#duel .held', '#duel .eval', '#duel .balance', '#duel .even', '#duel .mark', '[data-key="ArrowLeft"]', '[data-key="ArrowRight"]', '#combo', '#stake'].map(selector => {
          const { left, top, right, bottom } = document.querySelector(selector).getBoundingClientRect()
          return { left, top, right, bottom }
        })
      }, duel)
      const at = `${name}, ${width}x${height}`
      if (PICTURES) await page.screenshot({ path: `${PICTURES}/duel-${name}-${width}x${height}.png` })
      const { panel, duel: whole, ...parts } = Object.fromEntries(places.map((place, i) => [['panel', 'duel', 'held', 'eval', 'bar', 'even', 'mark', 'left', 'right', 'combo', 'stake'][i], place]))
      const middle = ({ left, right }) => (left + right) / 2
      const markAt = parts.bar.left + (parts.bar.right - parts.bar.left) * winPercent(duel.hold) / 100
      assert.ok(Math.abs(middle(parts.mark) - markAt) < 3, `${at}: the label is right below its mark`)
      // The eval takes the place of the zero that it is near to.
      if (Math.abs(winPercent(duel.evals.at(-1)) - 50) < 10) delete parts.even
      const list = Object.entries(parts)
      for (const [part, { left, top, right, bottom }] of list) assert.ok(right > left && left >= panel.left && right <= panel.right && top >= panel.top && bottom <= panel.bottom + 0.5, `${at}: ${part} is in the panel`)
      list.forEach(([a, one], i) => list.slice(i + 1).forEach(([b, other]) => {
        const apart = Math.max(one.left - other.right, other.left - one.right, one.top - other.bottom, other.top - one.bottom)
        assert.ok(apart >= -0.5, `${at}: ${a} and ${b} overlap by ${-apart}`)
      }))
      assert.ok(Math.abs((parts.left.left + parts.right.right) - (whole.left + whole.right)) < 2, `${at}: the arrows are in the middle`)
      assert.ok(parts.right.left - parts.left.right < 16, `${at}: they are side by side`)
    }
    await context.close()
  })
})
