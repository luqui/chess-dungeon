import test from 'node:test'
import assert from 'node:assert/strict'

// Blends that a phone's graphics chip is slow at, as they mix the channels of what is there already.
const SLOW = ['hue', 'saturation', 'color', 'luminosity']

// A page that notes what canvases on it are asked for, as { canvas, call, mode, source }.
function fakePage() {
  const calls = []
  const listeners = []
  class Image { width = 320; height = 320; decode() { return Promise.resolve() } }
  function makeCanvas() {
    const canvas = {}
    const state = { globalCompositeOperation: 'source-over', globalAlpha: 1 }
    const context = new Proxy(state, {
      get: (own, name) => own[name] ?? ((...args) => {
        calls.push({ canvas, call: name, mode: own.globalCompositeOperation, source: args[0] })
        if (name === 'createPattern') return { source: args[0], setTransform() {} }
        if (/Gradient$/.test(name)) return { addColorStop() {} }
      }),
    })
    return Object.assign(canvas, { getContext: () => context })
  }
  Object.assign(globalThis, {
    Image, DOMMatrix: class {},
    document: {
      createElement: makeCanvas, fonts: { load: () => Promise.resolve() }, visibilityState: 'visible',
      addEventListener: (name, act) => name === 'visibilitychange' && listeners.push(act),
    },
  })
  return { calls, Image, makeCanvas, comeBack: () => listeners.forEach(act => act()) }
}

test('what is drawn in each frame leaves the slow work to a first time, and to when the page comes back', async () => {
  const { calls, Image, makeCanvas, comeBack } = fakePage()
  const { arch, loadMasonry, shutDoor, steps, styleAt } = await import('../masonry.js')
  await loadMasonry()
  const page = makeCanvas()
  const draw = () => {
    calls.length = 0
    for (const depth of [0, 1, 4, 9]) {
      const style = styleAt(depth)
      arch(page.getContext(), 0, 0, 26, 42, 3, depth)
      shutDoor(page.getContext(), style.door, 0, 0, 26, 42)
      steps(page.getContext(), { x: 0, y: 0, width: 18 }, { x: 0, y: 30, width: 18 }, style)
    }
    const onPage = calls.filter(({ canvas }) => canvas === page)
    assert.ok(onPage.some(({ call }) => call === 'drawImage'))
    assert.deepEqual(onPage.filter(({ mode }) => SLOW.includes(mode)), [])
    assert.deepEqual(onPage.filter(({ source }) => source instanceof Image), [])
    return calls.length - onPage.length
  }
  assert.ok(draw() > 0)
  assert.equal(draw(), 0)
  // The system may have dropped what the graphics chip held.
  comeBack()
  assert.ok(draw() > 0)
  assert.equal(draw(), 0)
})
