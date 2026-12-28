import { around, lineTo, widen } from './atlas.js'
import { applyUci } from './book.js'
import { inside } from './camera.js'

const SIZES = [15, 13, 11, 9.5]
const LINE_HEIGHT = 1.12
const PADDING = 3
// Regions that fill more of the panel than this are too close to be named as one.
const TOO_CLOSE = 0.62
const TOO_SMALL = 22
// The sizes of the names of moves, and their share of the wing.
const MOVE_SIZES = { least: 7.5, most: 13, share: 0.3 }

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
// height, anchor } around a centre.
// - The `anchor` is the place of the centre in the wing.
// - `view` is where the wing that the trainee is in lies.
// - `focus` is the clear part of the panel.
// - `measure` gives the width of a text at a size.
export function placeLabels({ atlas, book, view, panel, focus, measure }) {
  const labels = []
  const path = new Set(around(view.wing))
  const visit = (wing, box, outer) => {
    const onPath = path.has(wing)
    const inView = overlap(box, focus)
    if (!onPath && (wing.uncharted || inView.width < TOO_SMALL || inView.height < SIZES.at(-1))) return
    if (wing.uci) atlas.enter(wing.parent, wing.uci)
    const name = book.name(wing.key) || outer
    const close = onPath || Math.max(box.width / focus.width, box.height / focus.height / 1.6) > TOO_CLOSE
    if (!close && name !== outer) {
      const label = fit(nameWithin(name, outer), inView, measure)
      if (label) {
        const [x, y] = [inView.x + inView.width / 2, inView.y + inView.height / 2]
        const anchor = { x: (x - box.x) / box.width, y: (y - box.y) / box.height, width: 0, height: 0 }
        labels.push({ wing, ...label, x, y, anchor })
      }
      return
    }
    for (const next of atlas.open(wing)) visit(next, inside(box, next.place), name)
  }
  const top = widen(view, panel)
  const outer = around(top.wing).slice(1).map(w => book.name(w.key)).find(Boolean) ?? ''
  visit(top.wing, top.box, outer)
  return labels
}

const isApart = (a, b) => { const { width, height } = overlap(a, b); return width <= 0 || height <= 0 }
const centred = ({ x, y, width, height }) => ({ x: x - width / 2, y: y - height / 2, width, height })

// Names the moves that the trainee has played, in the middle of their wings, unless the name
// of an opening is there. They are like the labels of placeLabels, which are `names`.
// `isFirst` tells whether the trainee moves first. Moves on the way to the view are left out.
export function placeMoves({ view, panel, focus, isFirst, isExplored, names, measure }) {
  const moves = []
  const path = new Set(around(view.wing))
  const named = new Set(names.map(({ wing }) => wing))
  const place = (wing, box) => {
    const inView = overlap(box, focus)
    const size = Math.min(MOVE_SIZES.most, MOVE_SIZES.share * Math.min(inView.width, inView.height))
    if (size < MOVE_SIZES.least) return
    const text = applyUci(wing.parent.key, wing.uci).san
    const [width, height] = [measure(text, size), size * LINE_HEIGHT]
    const [x, y] = [inView.x + inView.width / 2, inView.y + inView.height / 2]
    const spot = centred({ x, y, width, height })
    if (width > inView.width - PADDING || [...names, ...moves].some(other => !isApart(spot, centred(other)))) return
    const anchor = { x: (x - box.x) / box.width, y: (y - box.y) / box.height, width: 0, height: 0 }
    moves.push({ wing, rows: [text], size, x, y, width, height, anchor, isMove: true })
  }
  const visit = (wing, box) => {
    const inView = overlap(box, focus)
    if (inView.width <= 0 || inView.height <= 0) return
    if (wing.uci && !path.has(wing)) {
      if (!isExplored(wing)) return
      if ((lineTo(wing).length % 2 === 1) === isFirst && !named.has(wing)) place(wing, box)
    }
    for (const next of wing.wings ?? []) visit(next, inside(box, next.place))
  }
  const top = widen(view, panel)
  visit(top.wing, top.box)
  return moves
}
