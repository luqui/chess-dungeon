import { drawClearance } from './dungeonview.js'
import { LEVELS, levelInfo } from './levels.js'
import { lootIcon, sorted, tally } from './loot.js'
import { gate } from './voice.js'

// Draws the way into a dungeon. `plan` is null until the dungeon is surveyed.
export function drawGate(element, { color, dungeon, goal, cleared, place }) {
  const { level, grave, journey } = dungeon
  const set = (name, text) => { element.querySelector(`.${name}`).textContent = text }
  drawClearance(element, { cleared: cleared ?? 0, goal, hue: level.hue })
  set('name', gate.name(color))
  set('depth', gate.level(level))
  set('progress', cleared === null ? '' : gate.progress(cleared, goal))
  set('rooms', gate.rooms(dungeon))
  element.querySelector('.hoard').replaceChildren(...tally(dungeon.hoard).map(([kind, count]) => {
    const pile = document.createElement('span')
    pile.append(lootIcon(kind), count)
    return pile
  }))
  set('grave', grave ? gate.grave(grave.count, place) : '')
  set('action', gate.action(!!journey))
  element.querySelector('.levels').innerHTML = Array.from({ length: LEVELS }, (_, i) =>
    `<i class="${i + 1 < level.number ? 'done' : i + 1 === level.number ? 'here' : ''}" style="--hue: ${levelInfo(i + 1).hue}"></i>`).join('')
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
