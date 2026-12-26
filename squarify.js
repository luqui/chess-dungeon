// Tiles a { x, y, width, height } box with one box per weight, in the same order.
// Areas are proportional to the weights, and shapes as square as the squarified
// treemap algorithm (Bruls, Huizing and van Wijk) makes them.
export function squarify(weights, box) {
  const boxes = []
  const queue = weights.map((weight, i) => ({ weight, i })).sort((a, b) => b.weight - a.weight || a.i - b.i)
  let left = weights.reduce((a, b) => a + b, 0)
  let { x, y, width, height } = box
  while (queue.length) {
    const short = Math.min(width, height)
    const scale = width * height / left
    // How far from square the worst tile of a row is.
    const stretch = row => {
      const depth = sum(row) * scale / short
      return Math.max(...row.map(({ weight }) => weight * scale / depth ** 2).map(r => Math.max(r, 1 / r)))
    }
    const row = [queue.shift()]
    while (queue.length && stretch([...row, queue[0]]) <= stretch(row)) row.push(queue.shift())
    const depth = sum(row) * scale / short
    let offset = 0
    for (const { weight, i } of row) {
      const length = weight * scale / depth
      boxes[i] = width >= height ? { x, y: y + offset, width: depth, height: length }
        : { x: x + offset, y, width: length, height: depth }
      offset += length
    }
    if (width >= height) [x, width] = [x + depth, width - depth]
    else [y, height] = [y + depth, height - depth]
    left -= sum(row)
  }
  return boxes
}

const sum = row => row.reduce((total, { weight }) => total + weight, 0)
