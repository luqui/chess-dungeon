// What dungeons are drawn with, on canvases: stone, wood, lettering, and light.
import { whenSeenAgain } from './stills.js'

const TEXTURES = ['limestone', 'relics', 'plaster', 'brick', 'checker', 'flags', 'mud', 'door_oak', 'door_rot']
const TEXTURE_SIZE = 320
const FONT = '"Grenze Gotisch", Georgia, serif'
export const GOLD = '255,176,70'
export const COLD = '130,205,240'
export const MAGIC = '120,150,255'
const FLAME = '255,160,74'
const LANTERN = '255,176,96'
const RED = '255,70,40'

// How the dungeon looks at some depth: a castle in good order, then a dark church, then a filthy cellar. `size` and
// `tile` are the sizes of its stone and of its floor.
const STYLES = [
  { until: 3, stones: ['limestone', 'limestone', 'plaster'], floor: 'checker', door: 'door_oak', size: 60, tile: 40 },
  { until: 8, stones: ['relics', 'relics', 'plaster'], floor: 'flags', door: 'door_oak', size: 92, tile: 54 },
  { until: Infinity, stones: ['plaster', 'brick', 'mud'], floor: 'mud', door: 'door_rot', size: 74, tile: 80 },
]
export const styleAt = depth => STYLES.find(({ until }) => depth < until)

const images = new Map()

// Gets the pictures and the lettering ready. What fails to load is drawn plainly.
export const loadMasonry = () => Promise.allSettled([
  document.fonts.load(`600 16px ${FONT}`),
  ...TEXTURES.map(async name => {
    const image = new Image()
    image.src = `stone/${name}.webp`
    await image.decode()
    images.set(name, image)
  }),
])

// The brick of a colour.
export const brickOf = color => ARCHES[color === 'w' ? 0 : 1].name

export const lettering = size => `600 ${size}px ${FONT}`

// The stone around the doors of a hall is pale where White is to move, and dark where Black is.
const ARCHES = [
  { name: 'pale brick', mode: 'screen', color: 'rgba(222,208,184,.55)' },
  { name: 'dark brick', mode: 'multiply', color: 'rgb(80,76,86)' },
]

// Textures as they are drawn, by name. Phones are slow to draw from pictures and to blend colours, so that is done once.
const tiles = new Map()
const patterns = new Map()

function makeTile(name) {
  const tint = ARCHES.find(arch => arch.name === name)
  const canvas = document.createElement('canvas')
  resize(canvas, TEXTURE_SIZE, TEXTURE_SIZE)
  const context = canvas.getContext('2d')
  context.drawImage(images.get(tint ? 'brick' : name), 0, 0, TEXTURE_SIZE, TEXTURE_SIZE)
  for (const { mode, color } of tint ? [{ mode: 'saturation', color: 'rgba(128,128,128,.7)' }, tint] : []) {
    context.globalCompositeOperation = mode
    box(context, 0, 0, TEXTURE_SIZE, TEXTURE_SIZE, color)
  }
  return canvas
}

// The tile of a texture, or null if its picture did not load.
function tileOf(name) {
  if (!images.has(ARCHES.some(arch => arch.name === name) ? 'brick' : name)) return null
  if (!tiles.has(name)) tiles.set(name, makeTile(name))
  return tiles.get(name)
}

whenSeenAgain(() => [tiles, patterns].forEach(made => made.clear()))

// A texture as a fill, whose tiles are `size` wide and begin at a place.
export function textured(context, name, size, x = 0, y = 0, squash = 1) {
  const tile = tileOf(name)
  if (!tile) return '#4a4038'
  if (!patterns.has(name)) patterns.set(name, context.createPattern(tile, 'repeat'))
  const scale = size / TEXTURE_SIZE
  const pattern = patterns.get(name)
  pattern.setTransform(new DOMMatrix([scale, 0, 0, scale * squash, x, y]))
  return pattern
}

// Makes a canvas so large. One that is already keeps what was drawn on it.
export function resize(canvas, width, height) {
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height })
}

export function box(context, x, y, width, height, style) {
  context.fillStyle = style
  context.fillRect(x, y, width, height)
}

// Fills a box with a gradient from its top to its bottom, given as [offset, color].
export function shade(context, x, y, width, height, stops) {
  const gradient = context.createLinearGradient(0, y, 0, y + height)
  for (const stop of stops) gradient.addColorStop(...stop)
  box(context, x, y, width, height, gradient)
}

// The outline of a doorway that stands at `foot`.
export function archway(context, x, foot, width, height) {
  const radius = Math.min(width / 2, height)
  context.beginPath()
  context.moveTo(x - width / 2, foot)
  context.lineTo(x - width / 2, foot - height + radius)
  context.arc(x, foot - height + radius, radius, Math.PI, 0)
  context.lineTo(x + width / 2, foot)
  context.closePath()
}

// Builds the arch around a doorway, `thick` on each side, in a hall at some depth.
export function arch(context, x, foot, width, height, thick, depth) {
  archway(context, x, foot, width + 2 * thick, height + thick)
  context.fillStyle = textured(context, ARCHES[depth % 2].name, 34, x, foot)
  context.fill()
  archway(context, x, foot, width, height)
  Object.assign(context, { strokeStyle: 'rgba(6,4,8,.8)', lineWidth: 1 })
  context.stroke()
}

// Fills a doorway with a gradient from `above` to `below`.
export function openDoor(context, x, foot, width, height, above, below) {
  archway(context, x, foot, width, height)
  const gradient = context.createLinearGradient(0, foot - height, 0, foot)
  gradient.addColorStop(0, above)
  gradient.addColorStop(1, below)
  context.fillStyle = gradient
  context.fill()
}

export function shutDoor(context, name, x, foot, width, height) {
  archway(context, x, foot, width, height)
  context.save()
  context.clip()
  const tile = tileOf(name)
  if (tile) context.drawImage(tile, x - width / 2, foot - height, width, height)
  box(context, x - width / 2, foot - height, width, height, 'rgba(8,6,14,.35)')
  context.restore()
}

// Planks nailed across a doorway, `count` of them.
export function boards(context, x, foot, width, height, count = 3) {
  const thick = height * 0.6 / count
  for (let i = 0; i < count; i++) {
    context.save()
    context.translate(x, foot - height * (i + 0.55) / count)
    context.rotate((i % 2 ? 1 : -1) * 0.13)
    const half = width / 2 + 2
    box(context, -half - 0.7, -thick / 2 - 0.7, 2 * half + 1.4, thick + 2, '#0c0705')
    shade(context, -half, -thick / 2, 2 * half, thick, [[0, '#b98a58'], [0.25, '#94683d'], [1, '#5f3f24']])
    if (thick > 4) {
      for (const y of [-0.18, 0.2]) box(context, -half, y * thick, 2 * half, 0.6, 'rgba(40,20,8,.55)')
      for (const side of [-1, 1]) box(context, side * (half - 2.4) - 0.8, -0.8, 1.6, 1.6, '#1a1412')
    }
    context.restore()
  }
}

// Steps from one place down to another, which are { x, y, width }. They wind if `bend` maps parts of the way so.
// - `fade` tells how much of them vanishes on the way, and `dark` how dark they are.
export function steps(context, from, to, { floor, tile, tread = 3.6, bend = t => t, fade = 0, dark = 0, edge = '#0a080b' }) {
  const count = Math.max(2, Math.round((to.y - from.y) / tread))
  const height = (to.y - from.y) / count
  const { globalAlpha } = context
  for (let i = 0; i < count; i++) {
    const t = bend((i + 0.5) / count)
    const width = from.width + (to.width - from.width) * t
    const [x, y] = [from.x + (to.x - from.x) * t - width / 2, from.y + i * height]
    context.globalAlpha = globalAlpha * (1 - fade * i / count)
    box(context, x - 2, y, width + 4, height + 0.4, edge)
    box(context, x, y, width, height + 0.4, textured(context, floor, tile, from.x, from.y))
    if (dark) box(context, x, y, width, height + 0.4, `rgba(6,4,10,${dark})`)
    box(context, x, y + height / 2, width, height / 2 + 0.3, 'rgba(0,0,0,.6)')
  }
  context.globalAlpha = globalAlpha
}

// A doorway of light that turns, `open` from 0 to 1.
export function vortex(context, x, foot, width, height, seconds, open) {
  const middle = foot - height / 2
  context.save()
  archway(context, x, foot, width, height)
  context.clip()
  box(context, x - width / 2, foot - height, width, height, '#0a0a2a')
  context.globalCompositeOperation = 'lighter'
  glow(context, x, middle, height * 0.75 * open, MAGIC, 0.95)
  context.lineCap = 'round'
  for (let i = 0; i < 9; i++) {
    const size = open * (i + 1) / 9
    const turn = seconds * (2.6 - 0.2 * i) + i * 2.4
    context.beginPath()
    context.ellipse(x, middle, size * width * 0.55, size * height * 0.55, 0, turn, turn + 2.2)
    Object.assign(context, { strokeStyle: `rgba(${i % 3 ? MAGIC : '225,235,255'},${0.85 - 0.05 * i})`, lineWidth: 1.7 })
    context.stroke()
  }
  glow(context, x, middle, 11 * open, '240,245,255', 0.95)
  context.restore()
}

// A round glow, which is flatter if `squash` is less than 1.
export function glow(context, x, y, radius, rgb, alpha, squash = 1) {
  context.save()
  context.translate(x, y)
  context.scale(1, squash)
  const gradient = context.createRadialGradient(0, 0, 0, 0, 0, radius)
  gradient.addColorStop(0, `rgba(${rgb},${alpha})`)
  gradient.addColorStop(0.4, `rgba(${rgb},${alpha * 0.42})`)
  gradient.addColorStop(1, `rgba(${rgb},0)`)
  box(context, -radius, -radius, 2 * radius, 2 * radius, gradient)
  context.restore()
}

export const candlelight = (context, x, y, radius, alpha) => glow(context, x, y, radius, FLAME, alpha)
export const lanternlight = (context, x, y, radius, alpha, squash) => glow(context, x, y, radius, LANTERN, alpha, squash)
export const dangerlight = (context, x, y, radius, alpha, squash) => glow(context, x, y, radius, RED, alpha, squash)

// How a flame flickers over time.
export const flicker = (seconds, seed) => 1 + 0.07 * Math.sin(seconds * 8 + seed) + 0.05 * Math.sin(seconds * 19 + seed * 2.3)

// Light on a scene that is `scale` times as large on its canvas. It is dark but for what was lit.
export class Light {
  #canvas = document.createElement('canvas')

  // Dims all that was drawn by the light that `shine(context)` adds to the `dusk`, a fill for `width` by `height`.
  cast(context, { width, height, scale }, dusk, shine) {
    const canvas = this.#canvas
    resize(canvas, ...[width, height].map(side => Math.max(1, Math.round(side * scale / 2))))
    const layer = canvas.getContext('2d')
    layer.setTransform(scale / 2, 0, 0, scale / 2, 0, 0)
    layer.globalCompositeOperation = 'source-over'
    box(layer, 0, 0, width, height, typeof dusk === 'function' ? dusk(layer) : dusk)
    layer.globalCompositeOperation = 'lighter'
    shine(layer)
    context.save()
    context.globalCompositeOperation = 'multiply'
    context.drawImage(canvas, 0, 0, width, height)
    context.restore()
  }
}

export function candle(context, x, y, size, seconds = 0) {
  const wave = flicker(seconds, x)
  box(context, x - 1.1 * size, y, 2.2 * size, 6 * size, '#b9a27a')
  box(context, x - 2.6 * size, y + 6 * size, 5.2 * size, 1.4 * size, '#1a1210')
  context.save()
  context.globalCompositeOperation = 'lighter'
  glow(context, x, y - 2.5 * size, 9 * size, GOLD, 0.75 * wave)
  context.fillStyle = '#fff0c4'
  context.beginPath()
  context.ellipse(x, y - 2.4 * size, size, 2.6 * size * wave, 0, 0, 2 * Math.PI)
  context.fill()
  context.restore()
}

const PAWNS = {
  w: { body: ['#fffaf0', '#e2d6bf', '#8d7d66'], rim: '#0c0604' },
  b: { body: ['#6d6874', '#2c2932', '#0d0b10'], rim: '#cdbfa6' },
}

export function pawn(context, x, y, size, color) {
  const { body: shades, rim } = PAWNS[color]
  context.fillStyle = 'rgba(0,0,0,.6)'
  context.beginPath()
  context.ellipse(x, y + 1.5 * size, 9 * size, 2.6 * size, 0, 0, 2 * Math.PI)
  context.fill()
  context.beginPath()
  context.ellipse(x, y, 7 * size, 2.6 * size, 0, 0, 2 * Math.PI)
  context.moveTo(x - 6 * size, y)
  context.quadraticCurveTo(x - 1.6 * size, y - 5 * size, x - 2 * size, y - 13 * size)
  context.lineTo(x + 2 * size, y - 13 * size)
  context.quadraticCurveTo(x + 1.6 * size, y - 5 * size, x + 6 * size, y)
  context.moveTo(x + 4.6 * size, y - 13 * size)
  context.ellipse(x, y - 13 * size, 4.6 * size, 1.5 * size, 0, 0, 2 * Math.PI)
  context.moveTo(x + 4.4 * size, y - 17.5 * size)
  context.arc(x, y - 17.5 * size, 4.4 * size, 0, 2 * Math.PI)
  const body = context.createLinearGradient(x - 6 * size, 0, x + 6 * size, 0)
  shades.forEach((shade, i) => body.addColorStop(i / 2, shade))
  Object.assign(context, { strokeStyle: rim, lineWidth: 1.6, fillStyle: body })
  context.stroke()
  context.fill()
}

// An arrow that points down, with its tip at a place.
export function arrow(context, x, y, size) {
  context.beginPath()
  for (const [dx, dy] of [[0, 0], [-1, -1], [-0.4, -1], [-0.4, -2], [0.4, -2], [0.4, -1], [1, -1]]) context.lineTo(x + dx * size, y + dy * size)
  context.closePath()
  Object.assign(context, { strokeStyle: 'rgba(12,6,2,.9)', lineWidth: 2, lineJoin: 'round', fillStyle: '#ffcf70' })
  context.stroke()
  context.fill()
}

// An iron grate, red hot from what is behind it, that has come down to `foot`.
export function portcullis(context, x, foot, width, height, heat = 1) {
  const top = foot - height
  box(context, x - width / 2, top, width, height, 'rgba(24,2,2,.72)')
  context.save()
  context.globalCompositeOperation = 'lighter'
  dangerlight(context, x, foot - height / 2, height * 0.75, 0.75 * heat)
  context.restore()
  const [across, down] = [4, 4]
  for (const [grow, color] of [[1.4, '#160707'], [0, '#e8795c']]) {
    for (let i = 0; i < across; i++) {
      const at = x - width / 2 + (i + 0.5) * width / across
      box(context, at - 1.1 - grow / 2, top, 2.2 + grow, height - 4, color)
      context.beginPath()
      for (const [dx, dy] of [[-2 - grow / 2, -5], [2 + grow / 2, -5], [0, grow]]) context.lineTo(at + dx, foot + dy)
      context.fill()
    }
    for (let i = 0; i < down; i++) box(context, x - width / 2, top + (i + 0.4) * (height - 6) / down - grow / 2, width, 2 + grow, color)
  }
}

// Writes in the middle of a place, no wider than `room`.
export function write(context, text, x, y, { size, room = Infinity, color, outline = 'rgba(0,0,0,.8)' }) {
  context.font = lettering(size)
  const { width } = context.measureText(text)
  if (width > room) context.font = lettering(size * room / width)
  Object.assign(context, { textAlign: 'center', textBaseline: 'middle', lineJoin: 'round', lineWidth: 1.6, strokeStyle: outline, fillStyle: color })
  context.strokeText(text, x, y)
  context.fillText(text, x, y)
}
