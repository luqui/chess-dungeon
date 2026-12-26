// Calls a function on the other side of a port, such as a worker, as if it were here.

// Answers the calls that come through a port with an async function.
export function serve(port, answer) {
  port.onmessage = async ({ data: { id, args } }) => {
    try {
      port.postMessage({ id, value: await answer(...args) })
    } catch (error) {
      port.postMessage({ id, error: error.message })
    }
  }
}

// The function that is served on the other side.
export function connect(port) {
  const calls = new Map()
  let failure = null
  let count = 0
  port.onmessage = ({ data: { id, value, error } }) => {
    const { resolve, reject } = calls.get(id)
    calls.delete(id)
    if (error === undefined) resolve(value)
    else reject(new Error(error))
  }
  port.onerror = ({ message }) => {
    failure = new Error(message || 'the other side could not load')
    calls.forEach(({ reject }) => reject(failure))
    calls.clear()
  }
  return (...args) => new Promise((resolve, reject) => {
    if (failure) return reject(failure)
    calls.set(++count, { resolve, reject })
    port.postMessage({ id: count, args })
  })
}
