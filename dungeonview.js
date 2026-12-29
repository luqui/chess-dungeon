import { STEP, towardNext } from './combo.js'
import { lootPile } from './loot.js'
import { HEARTS } from './quest.js'
import { captions } from './voice.js'

// Starts the animation of a class, again if it had it. It replaces those of `others`.
function animate(element, name, others = [name]) {
  element.classList.remove(...others)
  void element.offsetWidth
  element.classList.add(name)
}

// Shows the loot of a level, on an element that holds a `.bar`.
export function drawProgress(element, { progress, hue }) {
  const { home, carried, goal } = progress
  const bar = element.querySelector('.bar')
  bar.setAttribute('aria-label', captions.progress(progress))
  bar.style.setProperty('--home', Math.min(1, home / goal))
  bar.style.setProperty('--carried', Math.min(1, (home + carried) / goal))
  element.style.setProperty('--hue', hue)
}

// The hearts stay the same elements, so that losing one shows.
function drawHearts(element, hearts) {
  while (element.children.length < HEARTS) element.append(Object.assign(document.createElement('i'), { textContent: '\u2665\uFE0E' }))
  element.setAttribute('aria-label', captions.hearts(hearts, HEARTS))
  ;[...element.children].forEach((heart, i) => heart.classList.toggle('lost', i >= hearts))
}

export function drawDungeon(element, { level, progress, hearts }) {
  drawProgress(element, { progress, hue: level.hue })
  drawHearts(element.querySelector('#hearts'), hearts)
  element.querySelector('#level').textContent = level.name
  element.querySelector('#depth').textContent = `Level ${level.number}`
  element.querySelector('#progress').textContent = captions.progress(progress)
}

// Shows the multiplier and how far the next one is, and marks when it goes up or down.
export function drawCombo(element, { points, multiplier }) {
  if (!element.children.length) element.append(document.createElement('b'), ...Array.from({ length: STEP }, () => document.createElement('i')))
  const before = Number(element.dataset.multiplier ?? multiplier)
  const [label, ...pips] = element.children
  label.textContent = captions.multiplier(multiplier)
  pips.forEach((pip, i) => pip.classList.toggle('lit', i < towardNext(points)))
  element.setAttribute('aria-label', captions.combo(multiplier, towardNext(points), STEP))
  element.classList.toggle('active', multiplier > 1)
  element.dataset.multiplier = multiplier
  if (multiplier === before) return
  animate(element, multiplier > before ? 'up' : 'down', ['up', 'down'])
}

// Shows the elos that the trainee carries, and marks when there are more of them.
export function drawStake(element, elos) {
  const { length: count } = elos
  const before = Number(element.dataset.count ?? 0)
  element.dataset.count = count
  element.replaceChildren(lootPile(elos), captions.stake(count))
  if (count > before) animate(element, 'more')
}
