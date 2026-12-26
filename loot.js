import { randomFrom } from './chance.js'

// Gold chess pieces, the most precious first. There are as many of each as in a chess set,
// without the king.
const COUNTS = { queen: 1, rook: 2, bishop: 2, knight: 2, pawn: 8 }
const KINDS = Object.keys(COUNTS)
const SET = KINDS.flatMap(kind => Array(COUNTS[kind]).fill(kind))
const HEAP = 'heap'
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
  Promise.allSettled([...KINDS, HEAP].map(async kind => art.set(kind, await load(kind))))

// The loot of the room at a position. It is always the same.
export const lootOf = key => SET[Math.floor(randomFrom(key)() * SET.length)]

// The kinds of loot at some positions, the best first.
export const sorted = keys => keys.map(lootOf).sort((a, b) => KINDS.indexOf(a) - KINDS.indexOf(b))

// How many there are of each kind at some positions, as [kind, count], the best first.
export function tally(keys) {
  const kinds = sorted(keys)
  return [...new Set(kinds)].map(kind => [kind, kinds.filter(k => k === kind).length])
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
