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

// Shows the rooms that the trainee would lose, and marks when there are more of them.
export function drawStake(element, count) {
  const before = Number(element.dataset.count ?? 0)
  element.dataset.count = count
  element.textContent = captions.stake(count)
  if (count <= before) return
  element.classList.remove('more')
  void element.offsetWidth
  element.classList.add('more')
}
