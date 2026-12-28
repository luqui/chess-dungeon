import { Speaker } from './speaker.js'

const speaker = new Speaker()
const TAKES = [0, 1, 2, 3]
const takesOf = kind => TAKES.map(take => [take + 1, () => speaker.play({ kind, take })])
const once = kind => [['Play', () => speaker.play({ kind })]]
const file = name => () => new Audio(`sfx/${name}.mp3`).play()
const candidate = letter => TAKES.map(take => [`${letter}${take + 1}`, file(`candidates/${letter.toLowerCase()}-${take + 1}`)])

// Each row is a name and its buttons, as [label, play].
const SECTIONS = {
  'On the board': [['Move', takesOf('move')], ['Capture', takesOf('capture')], ['Check', takesOf('check')]],
  'In the dungeon': [
    ['Elos', [1, 3, 10, 40, 100].map(count => [count, () => speaker.play({ kind: 'loot', count })])],
    ['Portal', once('portal')], ['Ambush', once('ambush')], ['Mistake', once('mistake')], ['Death', once('death')],
  ],
  'Other recordings of pieces, to choose from': [
    ['A: in the game now', TAKES.map(take => [`A${take + 1}`, file(`piece-${take + 1}`)])],
    ['B: placed on a chess set', candidate('B')], ['C: on a wooden table and board', candidate('C')], ['D: pieces against each other', candidate('D')],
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
