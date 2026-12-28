import { randomFrom } from './chance.js'
import { isBrilliant } from './merit.js'

// Gold chess pieces, as many of each as in a chess set, without the king. They only differ
// in looks. What a brilliant move earns on top of the best one is a diamond.
const COUNTS = { queen: 1, rook: 2, bishop: 2, knight: 2, pawn: 8 }
const KINDS = Object.keys(COUNTS)
const SET = KINDS.flatMap(kind => Array(COUNTS[kind]).fill(kind))
const HEAP = 'heap'
export const DIAMOND = 'diamond'
const sourceOf = kind => `loot/${kind}.webp`

const art = new Map()

async function fetchArt(kind) {
  const image = new Image()
  image.src = sourceOf(kind)
  await image.decode()
  return image
}

// Gets the pictures ready for canvases. Those that fail to load are not drawn.
export const loadArt = (load = fetchArt) =>
  Promise.allSettled([...KINDS, HEAP, DIAMOND].map(async kind => art.set(kind, await load(kind))))

export const pickLoot = random => SET[Math.floor(random() * SET.length)]

// The piece that stands for something with a name, such as the position of a room.
export const lootOf = key => pickLoot(randomFrom(key))

// The height of a queen in a pile, and how far apart pieces lie there.
const PIECE = 64
const APART = { x: 20, y: 13 }
const MARGIN = 0.6 * PIECE

// Places in a mound, from the middle of the ground up and out. Those of the first `k` layers
// make a mound `k` high.
function* mound() {
  for (let layer = 0; ; layer++) {
    for (let row = layer; row >= 0; row--) {
      const column = layer - row
      yield { row, column }
      if (column) yield { row, column: -column }
    }
  }
}

// A pile with a piece for each of some elos, as { width, height, pieces }. The `pieces` are { kind, x, y, turn },
// with `x` from the middle and `y` up from the ground. More loot is added on top of what is there.
export function pileOf(elos) {
  const random = randomFrom('pile')
  const stray = size => (random() - 0.5) * size
  const pieces = mound().take(elos.length).map(({ row, column }) => ({
    kind: pickLoot(random), turn: stray(2.2),
    x: column * APART.x + stray(0.5 * APART.x), y: row * APART.y + stray(0.5 * APART.y),
  })).toArray().map((piece, i) => (isBrilliant(elos[i]) ? { ...piece, kind: DIAMOND, turn: piece.turn / 4 } : piece))
  if (!elos.length) return { width: 0, height: 0, pieces }
  const reach = Math.max(...pieces.map(({ x }) => Math.abs(x)))
  return { width: 2 * (reach + MARGIN), height: Math.max(...pieces.map(({ y }) => y)) + 2 * MARGIN, pieces }
}

// A picture of a pile, on a scale where a queen is 1em high.
export function lootPile(elos) {
  const { width, height, pieces } = pileOf(elos)
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width: Math.ceil(width), height: Math.ceil(height), className: 'pile' })
  canvas.style.width = `${width / PIECE}em`
  const context = canvas.getContext('2d')
  for (const { kind, x, y, turn } of pieces.toSorted((a, b) => b.y - a.y)) {
    context.save()
    context.translate(width / 2 + x, height - MARGIN - y)
    context.rotate(turn)
    drawLoot(context, kind, 0, 0, PIECE)
    context.restore()
  }
  return canvas
}

// Draws loot around a point, on a scale where a queen is `size` high.
export function drawLoot(context, kind, x, y, size, alpha = 1) {
  const image = art.get(kind)
  if (!image) return
  const scale = size / (art.get('queen') ?? image).height
  const [width, height] = [image.width * scale, image.height * scale]
  context.save()
  context.globalAlpha = alpha
  context.drawImage(image, x - width / 2, y - height / 2, width, height)
  context.restore()
}

export const drawHeap = (context, x, y, size) => drawLoot(context, HEAP, x, y, size)

export function lootIcon(kind) {
  const icon = document.createElement('img')
  Object.assign(icon, { src: sourceOf(kind), alt: '', className: 'loot' })
  return icon
}
