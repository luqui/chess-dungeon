import test from 'node:test'
import assert from 'node:assert/strict'
import { MATE_CP } from '../engine.js'
import { LEVELS, levelInfo } from '../levels.js'
import { achieved, captions, ceremony, climb, ending, gate, news, hints, noteOnMove, opening, pointing, remarks, standing } from '../voice.js'
import { evalFor, isPictured, limitFor, moveText, textOf } from '../wording.js'
import { at } from './fixture.js'

test("evals are told from White's side, whoever they are for", () => {
  assert.deepEqual([evalFor('w', 430), evalFor('b', 430)], ['+4.3', '−4.3'])
  assert.deepEqual([evalFor('w', -20), evalFor('b', -20)], ['−0.2', '+0.2'])
  assert.deepEqual([evalFor('w', 0), evalFor('b', 0), evalFor('b', 4)], ['+0.0', '+0.0', '+0.0'])
  assert.deepEqual([evalFor('w', MATE_CP), evalFor('b', MATE_CP), evalFor('w', -Infinity)], ['Mate', '−Mate', '−Mate'])
  assert.deepEqual([limitFor('w', 200), limitFor('b', 200)], ['above +2.0', 'below −2.0'])
})

test('a move is told with its number', () => {
  const line = [{ san: 'e4' }, { san: 'c5' }, { san: 'Nf3' }]
  assert.deepEqual([0, 1, 2, 3].map(n => moveText(line.slice(0, n))), ['', '1. e4', '1…c5', '2. Nf3'])
})

const place = { name: 'Italian Game', move: '3. Bc4' }
const level = { number: 2, name: 'The Back Rank', rating: 1200 }
const history = [{ key: at('e2e4') }]
const recovery = { san: 'Nxe5', best: 20, cp: -360, hold: 150, held: 0, evals: [360] }
const as = (color, more) => ({ color, side: color, history, stands: 0, ...more })
const refuting = more => as('w', { side: 'b', recovery: { ...recovery, ...more } })
const calm = { stable: true, portal: false, cp: 0 }

const standings = {
  'Refute Nxe5': refuting(),
  Refuted: refuting({ done: true, held: 3, evals: [360, 330] }),
  'Advantage lost': refuting({ isSunk: true, held: 3, evals: [360, 90] }),
  'Try again': as('w', { refuted: { san: 'Nxe5' }, footing: calm, free: true }),
  'At the gate': as('b', { history: [] }),
  Safe: as('w', { footing: calm, free: true }),
  Cleared: as('w', { footing: { ...calm, stable: false }, free: true }),
  Danger: as('w', { footing: { ...calm, stable: false }, free: false }),
  'White to move': as('b', { theirTurn: true, isWalking: true }),
  'Lantern low': as('w', { footing: calm, stands: -350, free: true }),
  'Lantern out': as('w', { footing: calm, stands: -700, free: true }),
  Portal: as('b', { footing: { stable: true, portal: true, cp: 250 }, free: true }),
  Slide: as('w', { review: { moves: [1, 2], highCp: 100, cp: -120 } }),
}

test('the title names where the trainee stands', () => {
  for (const [title, game] of Object.entries(standings)) assert.equal(textOf(standing(game, true).title), title)
  assert.equal(standing(as('w', { footing: null }), true), null)
  assert.equal(standing({ ...standings['White to move'], history: [] }, true).title, 'White to move', 'in the first hall too')
  assert.equal(standing(as('w', { history: [] }), false).title, 'Practice')
})

test('evals in what is said are for the right side', () => {
  assert.match(textOf(standing(standings.Portal, true).detail), /−2\.5/)
  assert.match(textOf(standing(refuting(), true).detail), /\+0\.2 to −3\.6\. Play Black and stay below −1\.5/)
  assert.match(textOf(standing(standings.Refuted, true).detail), /−3\.3/)
  assert.match(textOf(news({ result: 'home', via: 'portal', cp: 250, banked: 1 }, { color: 'b', level }).detail), /−2\.5/)
})

test('a refutation tells of the arrow only when there is one', () => {
  assert.match(textOf(standing(refuting({ hint: 'd7d5' }), true).detail), /Play Black.* arrow/)
  assert.doesNotMatch(textOf(standing(refuting(), true).detail), /arrow/)
})

test('a good move is praised by its merit, and a book move goes by its seal', () => {
  const told = (merit, isBest, isTheory = false) => noteOnMove('w', { san: 'a4', isTheory, earned: { merit, isBest, count: 3, times: 3 } })
  assert.deepEqual([1, 2, 3].map(merit => told(merit, false)), ['a4 is a good move.', 'a4 is a great move.', 'a4 is a brilliant move.'])
  assert.deepEqual([1, 2, 3].map(merit => told(merit, true)), ['a4 is the best move.', 'a4 is the best move.', 'a4 is a brilliant move.'])
  assert.ok(isPictured(told(1, true, true)))
  assert.match(noteOnMove('w', { san: 'a4', isTheory: true, cost: [20, -130] }), /\+0\.2 to −1\.3/)
})

test('where the picture shows how the trainee stands, nothing is written, and elsewhere no more than a title', () => {
  const written = title => ['title', 'detail'].filter(part => { const text = standing(standings[title], true)[part]; return text && !isPictured(text) })
  for (const title of ['Safe', 'Cleared', 'At the gate', 'Lantern low', 'Lantern out']) assert.deepEqual(written(title), [], title)
  for (const title of ['Danger', 'Portal', 'White to move', 'Try again', 'Refute Nxe5', 'Refuted', 'Advantage lost']) assert.deepEqual(written(title), ['title'], title)
})

test('a trainee who dies is told where the elos lie, or that they are gone', () => {
  assert.match(news({ result: 'died', lost: 3 }, { place }).detail, /3\. Bc4 in the Italian Game\.$/)
  assert.match(news({ result: 'died', lost: 3 }, { place: { ...place, name: null } }).detail, /^After 3\. Bc4, off-book\.$/)
  assert.deepEqual([opening(null, false), opening(null, true), opening('Italian Game', true)], ['Starting position', 'Off-book', 'Italian Game'])
  assert.match(news({ result: 'died', lost: 3, isGone: true }, { place }).detail, /gone for good/)
  assert.match(ending({ result: 'died', lost: 3, isGone: true }, { side: 'w', key: at('e2e4') }).detail, /lose 3 elos for good/)
  assert.match(gate.graves(8, [place]), /8 elos .* after 3\. Bc4$/)
  assert.match(gate.graves(8, [place, place]), /8 elos .* in 2 places$/)
})

test('all that is said is short, plain and in one style', () => {
  const said = [
    ...Object.values(standings).map(game => standing(game, true)),
    ...[0, 1].map(held => standing(refuting({ held, hint: 'd7d5' }), true)),
    ...Object.values(standings).map(game => standing({ ...game, side: 'w', color: 'w' }, true)),
    remarks.ambush({ color: 'b', san: 'c5' }), remarks.reclaimed, remarks.repaired('Nf3', 'h3'), remarks.same('h3'), remarks.held('Nxe5'), remarks.hurt(null), remarks.hurt(3), remarks.slip('Nxe5'),
    climb, pointing.home, pointing.portal, pointing.back, pointing.fog(true), pointing.fog(false), pointing.reply('Nf3', true), pointing.reply('Nf3', false), pointing.stuck, pointing.move('Nf3', true), pointing.move('Nf3', false), pointing.refuted('Nf3'), pointing.loot(1), pointing.loot(4),
    ...['died', 'won', 'drawn', 'lost'].map(result => ending({ result, cp: 200, lost: 12 }, { side: 'w', key: at('e2e4') })),
    ...[{ seen: 0, isTheory: true }, { seen: 3, isTheory: true }, { isTheory: false }, { isTheory: true, cost: [20, -130] },
      ...[1, 2, 3].flatMap(merit => [{ isTheory: true, earned: { merit, count: 1 } }, { isTheory: false, earned: { merit, count: merit } }, { isTheory: false, earned: { merit, times: 3, count: 3 * merit } }])]
      .map(about => ({ note: noteOnMove('w', { san: 'Nf3', ...about }) })),
    news({ result: 'died', lost: 12 }, { place }), news({ result: 'died', lost: 1 }, { place }), news({ result: 'died', lost: 1, isGone: true }, { place }), news({ result: 'died', lost: 0 }, { place }),
    ...['portal', 'walk'].map(via => news({ result: 'home', via, cp: 200, banked: 3, isRecord: true, rose: true }, { color: 'w', level })),
    ...[2, LEVELS, LEVELS + 1].map(number => ({ detail: ceremony(levelInfo(number)).detail })),
    ...Object.values(hints).map(detail => ({ detail })),
  ]
  const labels = [
    captions.found(1, 8), captions.duel('+0.2', '−3.6', 1, 6), captions.hearts(1, 5), captions.stake(1), captions.multiplier(3), captions.combo(3, 1, 4), captions.stake(6), captions.won(2, 'w'), gate.name('w'),
    achieved.level(level), achieved.rating(1137, 0), achieved.rating(1137, 40), gate.closed('b'), achieved.haul({ best: 6, carried: 0 }), achieved.haul({ best: 6, carried: 2 }), achieved.haul({ best: 0, carried: 0 }), captions.progress({ home: 123, goal: 500 }), gate.graves(2, [place]), gate.graves(12, [place, place]), gate.action(true),
  ]
  for (const text of [...said.flatMap(words => Object.values(words).flat().map(textOf)), ...labels]) {
    assert.doesNotMatch(text, /rooms? (\w+ )?(brought|at stake|lost|to win back|you lost)|(lose|bring|win|new) (\w+ )?(rooms?|them(?! all))/, `rooms stay where they are: ${text}`)
  }
  for (const text of [...said.flatMap(words => Object.values(words).flat().map(textOf)), ...labels]) {
    assert.doesNotMatch(text, /\bloot\b(?! the)|\b1 elos|\b([02-9]|\d\d+) elo\b/i, `elos are counted as such: ${text}`)
  }
  for (const words of said) {
    const { title, detail, note } = Object.fromEntries(Object.entries(words).map(([part, text]) => [part, text === undefined ? text : textOf(text)]))
    if (title !== undefined) assert.match(title, /^[A-Z0-9][^.!?]{2,24}$/, title)
    for (const text of [detail, note].filter(Boolean)) {
      assert.match(text, /^[A-Z0-9].*\.$|^[a-hNBRQKO]\S*(: | ).*\.$/, text)
      assert.doesNotMatch(text, /!|undefined|NaN|  /, text)
      for (const sentence of text.split(/(?<!\d)\. /)) assert.ok(sentence.split(' ').length <= 20, sentence)
    }
  }
  for (const label of labels) assert.doesNotMatch(label, /[.!]$|undefined|NaN/, label)
})
