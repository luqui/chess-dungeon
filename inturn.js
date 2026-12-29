// The same async function, but each call only starts once those before it have settled.
export function inTurn(call) {
  let last = Promise.resolve()
  return (...args) => {
    const answer = last.then(() => call(...args))
    last = answer.catch(() => {})
    return answer
  }
}
