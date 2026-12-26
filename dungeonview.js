import { lootPile } from './loot.js'
import { captions } from './voice.js'

// Shows the loot of a level, on an element that holds a `.bar`.
export function drawProgress(element, { progress, hue }) {
  const { home, carried, goal } = progress
  const bar = element.querySelector('.bar')
  bar.setAttribute('aria-label', captions.progress(progress))
  bar.style.setProperty('--home', Math.min(1, home / goal))
  bar.style.setProperty('--carried', Math.min(1, (home + carried) / goal))
  element.style.setProperty('--hue', hue)
}

export function drawDungeon(element, { level, progress }) {
  drawProgress(element, { progress, hue: level.hue })
  element.querySelector('#level').textContent = level.name
  element.querySelector('#depth').textContent = `Level ${level.number}`
  element.querySelector('#progress').textContent = captions.progress(progress)
}

// Shows how much loot the trainee carries, and marks when there is more of it.
export function drawStake(element, count) {
  const before = Number(element.dataset.count ?? 0)
  element.dataset.count = count
  element.replaceChildren(lootPile(count), captions.stake(count))
  if (count <= before) return
  element.classList.remove('more')
  void element.offsetWidth
  element.classList.add('more')
}
