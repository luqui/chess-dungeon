// The same async function, but it is only called once for the same arguments, unless that fails.
export function remembered(call) {
  const answers = new Map()
  return (...args) => {
    const id = JSON.stringify(args)
    if (!answers.has(id)) {
      const answer = call(...args)
      answers.set(id, answer)
      answer.catch(() => answers.delete(id))
    }
    return answers.get(id)
  }
}
