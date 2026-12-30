import { drawProgress, write } from './dungeonview.js'
import { LEVELS, levelInfo } from './levels.js'
import { lootPile } from './loot.js'
import { achieved, captions, gate } from './voice.js'

const setter = element => (name, text) => { element.querySelector(`.${name}`).textContent = text }

// Draws what the trainee has achieved.
export function drawQuest(element, { level, rating, progress, best, carried, hoard }) {
  const set = setter(element)
  drawProgress(element, { progress, hue: level.hue })
  set('rating', achieved.rating(rating, carried))
  set('depth', achieved.level(level))
  set('progress', captions.progress(progress))
  set('best', achieved.haul({ best, carried }))
  element.querySelector('.hoard').replaceChildren(lootPile(hoard))
  element.querySelector('.levels').innerHTML = Array.from({ length: LEVELS }, (_, i) =>
    `<i class="${i + 1 < level.number ? 'done' : i + 1 === level.number ? 'here' : ''}" style="--hue: ${levelInfo(i + 1).hue}"></i>`).join('')
}

// Draws the way in for one colour. `away` is the colour that the trainee is on a trip as,
// or null, and `dropped` how much loot lies at some `places` on this side.
export function drawGate(element, { color, level, away, dropped, places }) {
  const set = setter(element)
  const isClosed = !!away && away !== color
  element.style.setProperty('--hue', level.hue)
  element.disabled = isClosed
  set('name', gate.name(color))
  set('note', isClosed ? gate.closed(away) : dropped ? gate.graves(dropped, places) : '')
  set('action', isClosed ? '' : gate.action(!!away))
}

// `loot` are the elos that the news is about. A `hint` may go with it.
export function drawNews(element, news, loot = [], hint = '') {
  element.hidden = !news
  if (!news) return
  element.className = news.tone
  element.querySelector('h2').textContent = news.title
  write(element.querySelector('p'), news.detail)
  element.querySelector('.hint').textContent = hint
  element.querySelector('.haul').replaceChildren(lootPile(loot))
  element.querySelector('.badges').replaceChildren(...news.badges.map(text => {
    const badge = document.createElement('b')
    badge.textContent = text
    return badge
  }))
}
