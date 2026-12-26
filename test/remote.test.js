import test from 'node:test'
import assert from 'node:assert/strict'
import { connect, serve } from '../remote.js'

test('a function on the other side of a port answers each call with its own result', async () => {
  const { port1, port2 } = new MessageChannel()
  serve(port1, async (n, ms) => {
    await new Promise(resolve => setTimeout(resolve, ms))
    if (n < 0) throw new Error(`no root of ${n}`)
    return Math.sqrt(n)
  })
  const root = connect(port2)
  const answers = await Promise.allSettled([root(4, 20), root(-1, 10), root(9, 0)])
  port1.close()
  assert.deepEqual(answers.map(a => a.value ?? a.reason.message), [2, 'no root of -1', 3])
})

test('when the other side breaks down, every call fails', async () => {
  const port = { postMessage() {} }
  const call = connect(port)
  const waiting = call(1)
  port.onerror({ message: 'gone' })
  await assert.rejects(waiting, /gone/)
  await assert.rejects(call(2), /gone/)
})
