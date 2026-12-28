import { MOST } from './combo.js'
import { Speaker } from './speaker.js'

const speaker = new Speaker()
const row = (name, kind) => [name, [['Play', () => speaker.play({ kind })]]]
// Each row is a name and its buttons, as [label, play].
const SECTIONS = {
  'On the board': [row('Move', 'move'), row('Capture', 'capture'), row('Check', 'check')],
  'In the dungeon': [
    ['Elos', [1, 3, 10, 40, 100].map(count => [count, () => speaker.play({ kind: 'loot', count })])],
    ['Multiplier', Array.from({ length: MOST - 1 }, (_, i) => [`×${i + 2}`, () => speaker.play({ kind: 'multiplier', count: i + 2 })])],
    row('Portal', 'portal'), row('Ambush', 'ambush'), row('Mistake', 'mistake'), row('Death', 'death'), row('New level', 'level'),
  ],
}

const make = (tag, props, ...children) => {
  const element = Object.assign(document.createElement(tag), props)
  element.append(...children)
  return element
}

document.querySelector('main').append(...Object.entries(SECTIONS).flatMap(([title, rows]) => [
  make('h2', {}, title),
  ...rows.map(([name, buttons]) => make('div', { className: 'row' }, make('span', {}, name),
    ...buttons.map(([label, onclick]) => make('button', { onclick, ariaLabel: `${name} ${label}` }, String(label))))),
]))
