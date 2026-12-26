import { drawProgress } from './dungeonview.js'
import { LEVELS, levelInfo } from './levels.js'
import { lootIcon, sorted, tally } from './loot.js'
import { achieved, gate } from './voice.js'

const setter = element => (name, text) => { element.querySelector(`.${name}`).textContent = text }

// Draws what the trainee has achieved.
export function drawQuest(element, { level, progress, best, carried, hoard }) {
  const set = setter(element)
  drawProgress(element, { progress, hue: level.hue })
  set('name', level.name)
  set('depth', achieved.level(level))
  set('progress', achieved.progress(progress, level.number))
  set('best', achieved.haul({ best, carried }))
  element.querySelector('.hoard').replaceChildren(...tally(hoard).map(([kind, count]) => {
    const pile = document.createElement('span')
    pile.append(lootIcon(kind), count)
    return pile
  }))
  element.querySelector('.levels').innerHTML = Array.from({ length: LEVELS }, (_, i) =>
    `<i class="${i + 1 < level.number ? 'done' : i + 1 === level.number ? 'here' : ''}" style="--hue: ${levelInfo(i + 1).hue}"></i>`).join('')
}

// Draws the way in for one colour. `away` is the colour that the trainee is on a trip as,
// or null, and `place` is where the grave is, if it is on this side.
export function drawGate(element, { color, level, away, grave, place }) {
  const set = setter(element)
  const isClosed = !!away && away !== color
  element.style.setProperty('--hue', level.hue)
  element.disabled = isClosed
  set('name', gate.name(color))
  set('note', isClosed ? gate.closed(away) : grave ? gate.grave(grave.count, place) : '')
  set('action', isClosed ? '' : gate.action(!!away))
}

const MOST_ICONS = 40

// `loot` are the rooms whose loot the news is about.
export function drawNews(element, news, loot = []) {
  element.hidden = !news
  if (!news) return
  element.className = news.tone
  element.querySelector('h2').textContent = news.title
  element.querySelector('p').textContent = news.detail
  element.querySelector('.haul').replaceChildren(...sorted(loot).slice(0, MOST_ICONS).map((kind, i) => {
    const icon = lootIcon(kind)
    icon.style.setProperty('--turn', i)
    return icon
  }))
  element.querySelector('.badges').replaceChildren(...news.badges.map(text => {
    const badge = document.createElement('b')
    badge.textContent = text
    return badge
  }))
}
