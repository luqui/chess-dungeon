import { LEVELS } from './levels.js'
import { lootIcon, pickLoot } from './loot.js'
import { ceremony } from './voice.js'

const RAIN = 70
const COUNT_MS = 2300
const ROWS = 8

const sceneOf = number => `levels/${Math.min(number, LEVELS)}.webp`

// Gets the picture of a level ready.
export async function prepareScene(number) {
  const image = new Image()
  image.src = sceneOf(number)
  await image.decode().catch(() => {})
}

function rain() {
  return Array.from({ length: RAIN }, () => {
    const icon = lootIcon(pickLoot(Math.random))
    const place = { '--x': Math.random(), '--y': Math.random(), '--turn': Math.random() - 0.5, '--when': Math.random() }
    for (const [name, value] of Object.entries(place)) icon.style.setProperty(name, value)
    return icon
  })
}

function count(element, goal) {
  const start = performance.now()
  const step = now => {
    const t = Math.min(1, Math.max(0, (now - start) / COUNT_MS))
    element.textContent = Math.round(goal * (1 - (1 - t) ** 2))
    if (t < 1 && element.isConnected) requestAnimationFrame(step)
  }
  step(start)
}

// Celebrates a new level on a dialog: the loot pours in, a pawn walks up the board and
// becomes a queen, and the level opens. It cost `goal` loot. Calls
// `onCrown` as the pawn is crowned, or at once if nothing moves. Resolves once the trainee
// goes on. A click skips to the end.
export function celebrate(dialog, { level, goal, onCrown }) {
  const part = name => dialog.querySelector(`.${name}`)
  const { depth, name, detail } = ceremony(level)
  dialog.style.setProperty('--hue', level.hue)
  part('scene').style.backgroundImage = `url(${sceneOf(level.number)})`
  part('rain').replaceChildren(...rain())
  part('file').replaceChildren(...Array.from({ length: ROWS }, () => document.createElement('i')))
  part('walker').replaceChildren(lootIcon('pawn'), lootIcon('queen'))
  part('depth').textContent = depth
  part('name').textContent = name
  part('detail').textContent = detail
  dialog.showModal()
  count(part('sum'), goal)
  const skip = ({ target }) => {
    if (!target.closest('button')) dialog.getAnimations({ subtree: true }).forEach(animation => animation.finish())
  }
  dialog.addEventListener('click', skip)
  part('flash').onanimationstart = onCrown
  if (!part('flash').getAnimations().length) onCrown()
  return new Promise(resolve => dialog.addEventListener('close', () => {
    dialog.removeEventListener('click', skip)
    resolve()
  }, { once: true }))
}
