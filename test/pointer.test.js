import test from 'node:test'
import assert from 'node:assert/strict'
import { watchPointer } from '../pointer.js'

// An element whose targets are the numbers on its x axis, but for 0.
function watched() {
  const listeners = {}
  const log = []
  const element = { addEventListener: (type, f) => { listeners[type] = f } }
  const pointer = watchPointer(element, {
    targetAt: x => x || null, same: (a, b) => a === b,
    preview: x => log.push(`see ${x}`), act: x => log.push(`go ${x}`),
  })
  const sendTo = isControl => (type, x, pointerType) =>
    listeners[type]?.({ clientX: x, clientY: 0, pointerType, target: { closest: () => (isControl ? {} : null) } })
  const [send, sendToControl] = [false, true].map(sendTo)
  // Some browsers follow a tap by the events of a mouse in the same place.
  const tap = (x, mimics) => {
    send('touchstart', x)
    send('touchend', x)
    if (mimics) send('pointermove', x, 'mouse')
    send('click', x, mimics ? 'mouse' : 'touch')
  }
  return { log, pointer, send, sendToControl, tap }
}

test('a mouse previews by hovering, and acts by a click', () => {
  const { log, send } = watched()
  for (const x of [1, 1, 2, 0]) send('pointermove', x, 'mouse')
  send('pointermove', 3, 'mouse')
  send('click', 3, 'mouse')
  send('pointermove', 4, 'mouse')
  send('pointerleave', 0, 'mouse')
  assert.deepEqual(log, ['see 1', 'see 2', 'see null', 'see 3', 'go 3', 'see 4', 'see null'])
})

test('a finger previews by one tap, and acts by another in the same place', () => {
  for (const mimics of [false, true]) {
    const { log, tap, pointer } = watched()
    for (const x of [1, 2, 2, 3, 0, 3]) tap(x, mimics)
    pointer.forget()
    tap(3, mimics)
    assert.deepEqual(log, ['see 1', 'see 2', 'go 2', 'see 3', 'see null', 'see 3', 'see 3'], `mimics a mouse: ${mimics}`)
  }
})

test('a control over the element hides what is behind it, and is not taken for it', () => {
  const { log, send, sendToControl, tap } = watched()
  send('pointermove', 1, 'mouse')
  sendToControl('pointermove', 1, 'mouse')
  sendToControl('click', 1, 'mouse')
  assert.deepEqual(log.splice(0), ['see 1', 'see null'])
  tap(2)
  sendToControl('click', 2, 'touch')
  tap(2)
  assert.deepEqual(log, ['see 2', 'see 2'])
})
