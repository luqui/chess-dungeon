// Numbers from 0 to 1 that look random, but only depend on a text.
export function randomFrom(text) {
  let state = 1
  for (const letter of text) state = (state * 31 + letter.charCodeAt(0)) % 2147483647
  state ||= 1
  return () => (state = (state * 48271) % 2147483647) / 2147483647
}

// One such number. Names that are alike have numbers that are not.
export function chanceOf(name) {
  const random = randomFrom(name)
  random()
  return random()
}
