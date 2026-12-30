import test from 'node:test'
import assert from 'node:assert/strict'

const listeners = []
globalThis.document = {
  visibilityState: 'visible', addEventListener: (_, act) => listeners.push(act),
  createElement: () => {
    const canvas = {}
    canvas.context = { setTransform: (...transform) => { canvas.transform = transform } }
    return Object.assign(canvas, { getContext: () => canvas.context })
  },
}
const { Stills } = await import('../stills.js')

function painter(most) {
  const stills = new Stills(most)
  return (id, scale = 2, area = { x: 0, y: 0, width: 10, height: 10 }) => {
    let [painted, drawn] = [0, null]
    stills.draw({ drawImage: (...args) => { drawn = args } }, id, scale, area, () => painted++)
    return { painted, drawn }
  }
}

test('a still is painted once for each scale, and again when the page comes back', () => {
  const draw = painter()
  assert.deepEqual([draw('a'), draw('a'), draw('b'), draw('a', 3), draw('a')].map(({ painted }) => painted), [1, 0, 1, 1, 0])
  listeners.forEach(act => act())
  assert.equal(draw('a').painted, 1)
})

test('only the stills that were drawn last are kept', () => {
  const draw = painter(2)
  assert.deepEqual(['a', 'b', 'a', 'c', 'a', 'b'].map(id => draw(id).painted), [1, 1, 0, 1, 0, 1])
})

test('a still covers its box with whole pixels, each of which is one of the page', () => {
  for (let i = 0; i < 200; i++) {
    const [x, y, width, height, scale] = [-50.3 + i * 0.71, 20.9 - i * 1.13, 1 + i * 0.37, 2 + i * 0.53, 1 + (i % 17) / 7]
    const [canvas, left, top, wide, high] = painter()('a', scale, { x, y, width, height }).drawn
    const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`)
    near(wide * scale, canvas.width)
    near(high * scale, canvas.height)
    near(left * scale, -canvas.transform[4])
    near(top * scale, -canvas.transform[5])
    for (const side of [left, top, wide, high]) near(side * scale, Math.round(side * scale))
    assert.ok(left <= x + 1e-9 && top <= y + 1e-9 && left + wide >= x + width - 1e-9 && top + high >= y + height - 1e-9)
  }
})
