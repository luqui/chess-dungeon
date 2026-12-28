import { Speaker } from './speaker.js'

const speaker = new Speaker()
const row = (name, kind) => [name, [['Play', () => speaker.play({ kind })]]]
// Candidates are heard as they would be in the game, with the piece that moves.
const candidate = (kind, number, name, isMove = false) => [`${number}. ${name[0].toUpperCase()}${name.slice(1).replaceAll('-', ' ')}`, [['Play', () => {
  if (isMove) speaker.play({ kind: 'move' })
  new Audio(`sfx/candidates/${kind}-${name}.mp3`).play()
}]]]
const CHECKS = ['swords', 'anvil', 'chain', 'trap', 'shield', 'church-bell']
const AMBUSHES = ['blade', 'gate', 'chains', 'snarl', 'roar', 'war-horn', 'gate-snarl']

// Each row is a name and its buttons, as [label, play].
const SECTIONS = {
  'Check, to choose from': CHECKS.map((name, i) => candidate('check', `C${i + 1}`, name, true)),
  'Ambush, to choose from': AMBUSHES.map((name, i) => candidate('ambush', `A${i + 1}`, name)),
  'In the game now': [
    row('Move', 'move'), row('Capture', 'capture'), row('Check', 'check'), row('Ambush', 'ambush'),
    ['Elos', [1, 3, 10, 40, 100].map(count => [count, () => speaker.play({ kind: 'loot', count })])],
    row('Portal', 'portal'), row('Mistake', 'mistake'), row('Death', 'death'),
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
