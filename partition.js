// How many ways to cut a box in two are tried. More of them make squarer boxes.
const TRIES = 5

const sum = items => items.reduce((total, { weight }) => total + weight, 0)
const stretch = (width, height) => Math.max(width / height, height / width)

// Numbers from 0 to 1 that look random, but only depend on a text.
export function randomFrom(text) {
  let state = 1
  for (const letter of text) state = (state * 31 + letter.charCodeAt(0)) % 2147483647
  state ||= 1
  return () => (state = (state * 48271) % 2147483647) / 2147483647
}

// How far from square a box is, or what the largest item leaves of it.
function strain(items, width, height) {
  const share = items[0].weight / sum(items)
  const [long, short] = [Math.max(width, height), Math.min(width, height)]
  if (items.length === 1 || share < 0.5) return long / short
  return Math.max(stretch(share * long, short), stretch((1 - share) * long, short))
}

// Tiles a { x, y, width, height } box with one box per weight, in the same order. Areas
// are proportional to the weights. The layout is irregular, up to `random`: the box is cut
// in two again and again, across its longer side, in the best of a few random ways.
export function partition(weights, box, random) {
  const boxes = []
  const cut = (items, { x, y, width, height }) => {
    if (items.length === 1) return void (boxes[items[0].i] = { x, y, width, height })
    const isWide = width >= height
    const total = sum(items)
    const halves = share => (isWide ? [[share * width, height], [(1 - share) * width, height]]
      : [[width, share * height], [width, (1 - share) * height]])
    const attempt = () => {
      const room = (0.25 + 0.5 * random()) * total
      const [first, second] = [[], []]
      let filled = 0
      for (const item of items) {
        const fits = filled + item.weight <= room
        if (fits) filled += item.weight
        ;(fits ? first : second).push(item)
      }
      if (!first.length) first.push(second.pop())
      const share = sum(first) / total
      const [a, b] = halves(share)
      return { first, second, share, strain: Math.max(strain(first, ...a), strain(second, ...b)) }
    }
    const best = Array.from({ length: TRIES }, attempt).reduce((a, b) => (b.strain < a.strain ? b : a))
    const isTurned = random() < 0.5
    const [first, second] = isTurned ? [best.second, best.first] : [best.first, best.second]
    const [a, b] = halves(isTurned ? 1 - best.share : best.share)
    cut(first, { x, y, width: a[0], height: a[1] })
    cut(second, { x: isWide ? x + a[0] : x, y: isWide ? y : y + a[1], width: b[0], height: b[1] })
  }
  cut(weights.map((weight, i) => ({ weight, i })).sort((a, b) => b.weight - a.weight || a.i - b.i), box)
  return boxes
}
