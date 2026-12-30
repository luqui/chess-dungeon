import { mix } from './blend.js'
import { chanceOf } from './chance.js'
import { OUT, lightOf } from './flame.js'
import { box, flicker, glow, resize } from './masonry.js'

const IRON = ['#1b1714', '#6d6054', '#2a231d']
const SPARKS = 9
// How long a spark glows, in seconds, and how far it rises. So few frames are drawn that anything faster would be seen to jump.
const SPARK = { life: 3.2, rise: 7 }
// Whatever turns by this each time never comes near where it just was.
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))
// How wide the light around a flame at its fullest is. It has to fit on the square.
const HALO = 43
const SHARPEST = 2
// The lantern is drawn on a square with sides this long, around its flame.
const SIZE = 120

const across = (context, from, to, colors) => {
  const gradient = context.createLinearGradient(from, 0, to, 0)
  colors.forEach((color, i) => gradient.addColorStop(i / (colors.length - 1), color))
  return gradient
}

function plate(context, y, top, bottom, height) {
  context.fillStyle = across(context, -bottom, bottom, IRON)
  context.beginPath()
  context.moveTo(-top, y)
  context.lineTo(top, y)
  context.lineTo(bottom, y + height)
  context.lineTo(-bottom, y + height)
  context.fill()
}

function drop(context, width, height, color) {
  context.fillStyle = color
  context.beginPath()
  context.moveTo(0, -height)
  context.bezierCurveTo(width * 0.5, -height * 0.45, width, -height * 0.2, width * 0.6, height * 0.12)
  context.quadraticCurveTo(0, height * 0.4, -width * 0.6, height * 0.12)
  context.bezierCurveTo(-width, -height * 0.2, -width * 0.5, -height * 0.45, 0, -height)
  context.fill()
}

// The lantern of the trainee, with a `flame` as in flame.js.
export class LanternView {
  constructor(canvas, flame) {
    Object.assign(this, { canvas, flame, context: canvas.getContext('2d') })
  }

  // Draws it as it is at a time in milliseconds, with a flame that has burned for so many `seconds`.
  draw(now, seconds) {
    const { width } = this.canvas.getBoundingClientRect()
    if (!width) return
    const { context, canvas } = this
    const pixels = Math.round(width * Math.min(SHARPEST, window.devicePixelRatio || 1))
    resize(canvas, pixels, pixels)
    const { glow: strength, gutter } = this.flame.at(now)
    const { magic } = lightOf(strength)
    // A magical flame burns calmly.
    const wave = mix(flicker(seconds, 0), 1 + 0.05 * Math.sin(seconds * 2.6), magic) * (1 - 0.45 * gutter * (0.5 + 0.5 * Math.sin(seconds * 31)))
    context.setTransform(pixels / SIZE, 0, 0, pixels / SIZE, pixels / 2, pixels / 2)
    context.clearRect(-SIZE / 2, -SIZE / 2, SIZE, SIZE)
    this.#drawBack()
    if (strength > OUT) this.#drawFire(strength, wave, seconds)
    else this.#drawSmoke(seconds)
    this.#drawFrame()
  }

  #drawBack() {
    const { context } = this
    context.strokeStyle = '#4d4239'
    context.lineWidth = 2
    context.beginPath()
    context.arc(0, -22, 6, Math.PI, 2 * Math.PI)
    context.stroke()
    box(context, -13, -15, 26, 32, 'rgba(12,10,12,.9)')
  }

  #drawFire(strength, wave, seconds) {
    const { context } = this
    const { reach, rgb, magic } = lightOf(strength)
    const size = mix(0.35, 1, Math.min(1, strength)) + 0.3 * magic
    context.save()
    context.globalCompositeOperation = 'lighter'
    glow(context, 0, 2, HALO * reach, rgb, (0.38 + 0.42 * Math.min(1, strength)) * wave)
    glow(context, 0, 4, 17 * size, rgb, 0.8)
    context.translate(0, 11)
    drop(context, 6.5 * size, 20 * size * wave, `rgba(${rgb},.9)`)
    drop(context, 3.4 * size, 12 * size * wave, magic > 0.5 ? '#f4fbff' : '#fff0c4')
    context.restore()
    if (magic) this.#drawSparks(magic, rgb, seconds)
  }

  #drawSparks(magic, rgb, seconds) {
    const { context } = this
    context.save()
    context.globalCompositeOperation = 'lighter'
    for (let i = 0; i < SPARKS; i++) {
      const age = seconds / SPARK.life + i / SPARKS
      const part = age % 1
      const born = i + SPARKS * Math.floor(age)
      const turn = born * GOLDEN_ANGLE
      const far = 19 + 9 * chanceOf(`spark ${born}`)
      const [x, y] = [far * Math.cos(turn), 4 + far * Math.sin(turn) - SPARK.rise * part]
      const shine = magic * Math.sin(Math.PI * part) ** 2
      glow(context, x, y, 6, rgb, shine)
      glow(context, x, y, 2, '255,255,255', shine)
    }
    context.restore()
  }

  // What is left of a flame that is out.
  #drawSmoke(seconds) {
    const { context } = this
    glow(context, 0, 11, 4, '200,70,40', 0.5 + 0.2 * Math.sin(seconds * 2))
    for (let i = 0; i < 4; i++) {
      const risen = (seconds * 0.22 + i / 4) % 1
      glow(context, 3 * Math.sin(seconds + i * 2 + risen * 4), 8 - 22 * risen, 3 + 4 * risen, '150,150,165', 0.22 * (1 - risen))
    }
  }

  #drawFrame() {
    const { context } = this
    for (const x of [-13, 11]) box(context, x, -15, 2, 32, across(context, x, x + 2, IRON))
    box(context, -0.6, -15, 1.2, 5, '#2a231d')
    plate(context, -23, 5, 16, 8)
    plate(context, 17, 16, 18, 6)
  }
}
