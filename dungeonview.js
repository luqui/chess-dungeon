import { lootIcon, sorted } from './loot.js'
import { captions } from './voice.js'
import { percent } from './wording.js'

// Shows how much of a level is cleared, on an element that holds a `.bar`.
export function drawClearance(element, { cleared, goal, hue }) {
  const bar = element.querySelector('.bar')
  bar.setAttribute('aria-label', `${percent(cleared)} of the level cleared, goal ${percent(goal)}`)
  bar.style.setProperty('--cleared', cleared)
  bar.style.setProperty('--goal', goal)
  element.style.setProperty('--hue', hue)
}

export function drawDungeon(element, { level, goal, cleared }) {
  drawClearance(element, { cleared, goal, hue: level.hue })
  element.querySelector('#level').textContent = level.name
  element.querySelector('#depth').textContent = `Level ${level.number}`
  element.querySelector('#cleared').textContent = `${percent(cleared)} cleared`
}

const MOST_ICONS = 5

// Shows the loot of some rooms, that the trainee carries, and marks when there is more of it.
export function drawStake(element, rooms) {
  const count = rooms.length
  const before = Number(element.dataset.count ?? 0)
  element.dataset.count = count
  element.replaceChildren(...sorted(rooms).slice(0, MOST_ICONS).map(lootIcon), captions.stake(count))
  if (count <= before) return
  element.classList.remove('more')
  void element.offsetWidth
  element.classList.add('more')
}
