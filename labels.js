import { project } from './camera.js'

const SIZES = [15, 13, 11, 9.5]
const LINE_HEIGHT = 1.12
const PADDING = 3
// Regions that fill more of the panel than this are too close to be named as one.
const TOO_CLOSE = 0.62
const TOO_SMALL = 22

// What a name adds to the name of the region around it.
export function nameWithin(name, around) {
  if (name.startsWith(around)) return name.slice(around.length).replace(/^[:,]?\s*/, '')
  const [family, ...variation] = name.split(': ')
  return variation.length && around.startsWith(family) ? variation.join(': ') : name
}

// Breaks a text into rows that fit a box, at the largest size that allows it.
function fit(text, box, measure) {
  for (const size of SIZES) {
    const rows = []
    for (const word of text.split(' ')) {
      const longer = rows.length ? `${rows.at(-1)} ${word}` : word
      if (rows.length && measure(longer, size) <= box.width - 2 * PADDING) rows[rows.length - 1] = longer
      else rows.push(word)
    }
    const width = Math.max(...rows.map(row => measure(row, size)))
    const height = rows.length * size * LINE_HEIGHT
    if (width <= box.width - 2 * PADDING && height <= box.height - 2 * PADDING) return { rows, size, width, height }
  }
  return null
}

function overlap(a, b) {
  const [x, y] = [Math.max(a.x, b.x), Math.max(a.y, b.y)]
  return { x, y, width: Math.min(a.x + a.width, b.x + b.width) - x, height: Math.min(a.y + a.height, b.y + b.height) - y }
}

// Names the regions in view with their openings, as { wing, rows, size, x, y, width,
// height, anchor } around a centre. The `anchor` is the place of the centre in the atlas. `line` leads to the region that the trainee is in, and
// `measure` gives the width of a text at a size. The `focus` is the clear part of the panel.
export function placeLabels({ atlas, book, camera, panel, focus, line, measure }) {
  const labels = []
  const visit = (wing, parent, around, path) => {
    const box = project(wing.box, camera, panel)
    const onPath = path !== null
    const inView = overlap(box, focus)
    if (!onPath && (inView.width < TOO_SMALL || inView.height < SIZES.at(-1))) return
    if (parent) atlas.enter(parent, wing.uci)
    const name = book.name(wing.key) || around
    const close = onPath || Math.max(box.width / focus.width, box.height / focus.height / 1.6) > TOO_CLOSE
    if (!close && name !== around) {
      const label = fit(nameWithin(name, around), inView, measure)
      if (label) {
        const [x, y] = [inView.x + inView.width / 2, inView.y + inView.height / 2]
        const scale = camera.width / panel.width
        labels.push({ wing, ...label, x, y, anchor: { x: camera.x + x * scale, y: camera.y + y * scale } })
      }
      return
    }
    for (const next of atlas.open(wing)) {
      if (!next.uncharted) visit(next, wing, name, path?.[0] === next.uci ? path.slice(1) : null)
    }
  }
  visit(atlas.root, null, '', line)
  return labels
}
