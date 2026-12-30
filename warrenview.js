import { ease } from './blend.js'
import { randomFrom } from './chance.js'
import { DIAMOND, drawHeap, drawLoot } from './loot.js'
import {
  COLD, GOLD, Light, arch, boards, box, brickOf, candle, candlelight, glow, lanternlight, lettering, openDoor, pawn, shade, shutDoor, steps, styleAt, textured, write,
} from './masonry.js'
import { SIGN, fitWarren, layoutWarren } from './warren.js'

const SHARPEST = 2
const DOOR = { hall: 27.5, room: 11, shut: 22 }
// The narrowest door that has room for the name of its move, and the smallest letters that can be read.
const NAMED = 13
const SMALLEST = 8

// Shows the whole of a castle that was explored, from afar. Its element is as high as that is deep, or less if the page gives it less.
export class WarrenView {
  #light = new Light()
  #shown = null
  #size = ''

  constructor(element) {
    this.element = element
    this.context = element.querySelector('canvas').getContext('2d')
    new ResizeObserver(() => { if (this.#sizeNow() !== this.#size) this.#draw() }).observe(element)
  }

  // - `nodes` are the halls, as from explored() in warren.js, and `nameOf(key)` names openings.
  // - `way` is the hall where the trainee is, or null if they are in town. They play `color`.
  // - `graves` are the halls where loot was dropped, and `gems` those where a brilliant move is left to be found.
  show(shown) {
    this.#shown = shown
    this.#draw()
  }

  #sizeNow() { return `${this.element.clientWidth} ${this.element.clientHeight}` }

  #widthOf(text, size) {
    this.context.font = lettering(size)
    return this.context.measureText(text).width
  }

  #draw() {
    const { clientWidth } = this.element
    if (!this.#shown || !clientWidth) return
    const { nodes, nameOf, way, graves, gems, color } = this.#shown
    const { context } = this
    const options = { width: clientWidth, way, nameOf, widthOf: (text, size) => this.#widthOf(text, size) }
    this.element.style.height = `${layoutWarren(nodes, options).height}px`
    const { clientHeight } = this.element
    this.#size = this.#sizeNow()
    if (!clientHeight) return
    const { zoom, width, rooms, placeOf } = fitWarren(nodes, { ...options, height: clientHeight })
    const height = clientHeight / zoom
    const sharpness = Math.min(SHARPEST, window.devicePixelRatio || 1)
    const scale = sharpness * zoom
    Object.assign(context.canvas, { width: Math.round(clientWidth * sharpness), height: Math.round(clientHeight * sharpness) })
    context.setTransform(scale, 0, 0, scale, 0, 0)
    box(context, 0, 0, width, height, textured(context, 'mud', 130))
    shade(context, 0, 0, width, height, [[0, 'rgba(14,12,18,.6)'], [1, 'rgba(8,7,12,.72)']])
    for (const room of rooms) this.#drawStairs(room)
    for (const room of rooms) this.#drawRoom(room, color)

    const placesOf = keys => [...new Set([...keys].map(placeOf).filter(Boolean))]
    const places = { gems: placesOf(gems), graves: placesOf(graves), trainee: way && placeOf(way) }
    this.#light.cast(context, { width, height, scale }, layer => {
      const dusk = layer.createLinearGradient(0, 0, 0, height)
      for (const [at, color] of [[0, '#6a6680'], [0.45, '#56546e'], [1, '#3a3a50']]) dusk.addColorStop(at, color)
      return dusk
    }, layer => this.#shine(layer, rooms, places, color))
    this.#drawMist(width, height)
    for (const room of rooms) this.#drawLights(room)
    for (const room of rooms) this.#drawSign(room)
    for (const { x, foot } of places.gems) drawLoot(context, DIAMOND, x, foot - 4, 13)
    for (const { x, foot } of places.graves) {
      context.save()
      context.globalCompositeOperation = 'lighter'
      glow(context, x, foot, 20, GOLD, 0.6)
      context.restore()
      drawHeap(context, x, foot - 1, 15)
    }
    if (places.trainee) pawn(context, places.trainee.x, places.trainee.foot + 2, 0.85, color)
  }

  #drawStairs({ stairs, x, width, top, depth, isOnWay, isHall }) {
    const { context } = this
    for (const from of stairs) {
      const wide = depth ? (isHall ? width : Math.min(width, 16)) : 60
      steps(context, { ...from, width: Math.min(from.width, wide, isHall ? Infinity : 16) }, { x, y: top, width: wide }, {
        ...styleAt(depth), tile: styleAt(depth).tile * 0.7, tread: 2.6, bend: ease, dark: isOnWay ? 0.08 : Math.min(0.5, 0.3 + depth * 0.03),
        edge: isOnWay ? '#a8763a' : '#0a080b',
      })
    }
  }

  #drawRoom({ x, width, top, foot, depth, scale, isOnWay, isHall, doors }, color) {
    const { context } = this
    const { stones, size, door: leaf } = styleAt(depth)
    const [left, high] = [x - width / 2, foot - top]
    box(context, left - 1.6, top - (isHall ? 4 : 1.8), width + 3.2, high + (isHall ? 5 : 3.4), textured(context, 'brick', 38, left, foot))
    box(context, left - 1.6, top - (isHall ? 4 : 1.8), width + 3.2, high + (isHall ? 5 : 3.4), isOnWay ? 'rgba(190,120,50,.4)' : 'rgba(8,6,10,.35)')
    box(context, left, top, width, high, depth ? textured(context, stones[0], size * 0.75, left, foot) : textured(context, brickOf(color), 38, left, foot))
    box(context, left, top, width, high, isOnWay ? 'rgba(40,20,5,.12)' : `rgba(10,7,16,${Math.min(0.55, 0.25 + depth * 0.04)})`)
    if (isHall) shade(context, left, top, width, high, [[0, 'rgba(4,3,8,.65)'], [0.4, 'rgba(4,3,8,.12)'], [1, 'rgba(4,3,8,.5)']])
    for (const door of doors) {
      const height = door.nodes.length ? DOOR.hall : Math.min(isHall && door.width > 12 ? DOOR.hall : DOOR.shut, 8 + 2 * door.width)
      if (isHall && door.width > 3) arch(context, door.x, foot, door.width, height, door.width > 12 ? 2 : 1, depth)
      if (!door.nodes.length) {
        if (door.width > 3) shutDoor(context, leaf, door.x, foot, door.width, height)
      } else if (isHall) openDoor(context, door.x, foot, door.width, DOOR.hall, '#040305', '#2a180d')
      else openDoor(context, door.x, foot, door.width, DOOR.room * scale, '#040305', '#1c100a')
      if (door.isRefuted && door.width > 3) boards(context, door.x, foot, door.width, height, 2)
    }
    if (!doors.length) openDoor(context, x, foot, 4.4, DOOR.room * scale, '#0a060a', '#0a060a')
  }

  #isLit = door => door.nodes.some(node => node.isCleared)

  #shine(layer, rooms, { gems, graves, trainee }, color) {
    const [{ x, top, foot, width }] = rooms
    lanternlight(layer, x, foot - 14, width / 2, 0.45, 0.35)
    if (color === 'w') box(layer, x - width / 2, top, width, foot - top, 'rgba(255,226,180,.4)')
    for (const { foot, scale, isHall, doors, isOnWay, stairs, x, top } of rooms) {
      for (const door of doors) {
        if (door.isOnWay) candlelight(layer, door.x, foot - 5 * scale, isHall ? 46 : 24 * scale, 0.95)
        else if (this.#isLit(door)) candlelight(layer, door.x, foot - 4 * scale, isHall ? 30 : 15 * scale, isHall ? 0.6 : 0.5)
      }
      if (!isOnWay) continue
      const from = stairs.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a))
      for (let t = 0; t <= 1; t += 0.25) lanternlight(layer, from.x + (x - from.x) * ease(t), from.y + (top - from.y) * t, 24, 0.5)
    }
    for (const { x, foot } of gems) glow(layer, x, foot - 6, 34, COLD, 0.95)
    for (const { x, foot } of graves) candlelight(layer, x, foot - 4, 40, 0.9)
    if (trainee) lanternlight(layer, trainee.x, trainee.foot - 8, 80, 0.9, 0.8)
  }

  // The light behind doors to rooms that are clear, and along the way.
  #drawLights({ foot, scale, isHall, doors }) {
    const { context } = this
    for (const door of doors) {
      if (!door.nodes.length) continue
      const isLit = this.#isLit(door)
      const height = isHall ? DOOR.hall : DOOR.room * scale
      if (door.isOnWay) openDoor(context, door.x, foot, door.width, height, '#a85a1e', '#ffcf82')
      else if (isLit) openDoor(context, door.x, foot, door.width, height, isHall ? 'rgba(120,60,20,.15)' : '#5a2f12', isHall ? 'rgba(226,138,58,.75)' : '#d98a3c')
      if (!isHall || door.width < NAMED) continue
      if (isLit) candle(context, door.x - door.width / 2 - 3.4, foot - 19, 0.75)
      write(context, door.nodes[0].san, door.x, foot - 11, { size: 15, room: door.width - 1, color: door.isOnWay ? '#ffe7b4' : isLit ? '#f3dcae' : '#a9a2b8' })
    }
  }

  // Signs are cut into the wall over the doors. On the way they are gilded.
  #drawSign({ sign, x, width, top, scale, isHall, isOnWay }) {
    if (!sign) return
    const { context } = this
    const full = isHall ? SIGN.hall : SIGN.size * scale
    const size = Math.min(full, full * (width - 6) / this.#widthOf(sign, full))
    if (size < SMALLEST) return
    const y = top + (isHall ? 10 : 7 * scale)
    const wide = this.#widthOf(sign, size)
    Object.assign(context, { textAlign: 'center', textBaseline: 'middle' })
    box(context, x - wide / 2 - 2, y - size / 2, wide + 4, size, isOnWay ? 'rgba(24,12,6,.72)' : 'rgba(20,12,10,.5)')
    context.fillStyle = '#050304'
    context.fillText(sign, x, y - 0.8)
    context.fillStyle = isOnWay ? '#ffcf7e' : '#c9a878'
    context.fillText(sign, x, y)
  }

  #drawMist(width, height) {
    const { context } = this
    const random = randomFrom('mist')
    context.save()
    context.globalCompositeOperation = 'screen'
    for (let i = 0; i < height / 28; i++) glow(context, width * random(), 150 + (height - 150) * random(), 60, '92,104,130', 0.13, 0.22)
    context.restore()
  }
}
