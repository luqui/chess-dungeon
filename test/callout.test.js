import test from 'node:test'
import assert from 'node:assert/strict'
import { MARGIN, placeCallout } from '../callout.js'
import { seeded } from './fixture.js'

const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

test('a card is in view beside its subject, with an arrow between them that touches neither', () => {
  const random = seeded(77)
  const between = (low, high) => low + (high - low) * random()
  let pointed = 0
  for (let i = 0; i < 5000; i++) {
    const view = { width: between(320, 1920), height: between(340, 1200) }
    const card = { width: between(200, 300), height: between(80, 190) }
    const [width, height] = [between(24, 300), between(24, 200)]
    const [left, top] = [between(0, view.width - width), between(0, view.height - height)]
    const subject = { left, top, right: left + width, bottom: top + height }
    const { arrow, ...place } = placeCallout(subject, card, view)
    const box = { left: place.left, top: place.top, right: place.left + card.width, bottom: place.top + card.height }
    const at = JSON.stringify({ view, card, subject, place, arrow })
    assert.ok(box.left >= MARGIN && box.top >= MARGIN && box.right <= view.width - MARGIN + 1e-6 && box.bottom <= view.height - MARGIN + 1e-6, at)
    if (!arrow) continue
    pointed++
    assert.ok(!overlaps(box, subject), at)
    const { x, y, turn } = arrow
    const [dx, dy] = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[turn]
    const isIn = ({ left, top, right, bottom }, x, y) => x >= left && x <= right && y >= top && y <= bottom
    assert.ok(isIn({ left: 0, top: 0, right: view.width, bottom: view.height }, x, y), at)
    assert.ok(!isIn(subject, x, y) && isIn(subject, x + 8 * dx, y + 8 * dy), `it points at the subject: ${at}`)
    assert.ok(!isIn(box, x, y) && isIn(box, x - 48 * dx, y - 48 * dy), `it comes from the card: ${at}`)
  }
  assert.ok(pointed > 4500, `${pointed} have an arrow`)
})

test('without a subject, or space beside it, there is a card alone', () => {
  const [card, view] = [{ width: 300, height: 150 }, { width: 360, height: 740 }]
  for (const subject of [null, { left: 0, top: 0, right: 360, bottom: 740 }]) assert.equal(placeCallout(subject, card, view).arrow, null)
})
