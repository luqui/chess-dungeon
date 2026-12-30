import { mix } from './blend.js'
import { randomFrom } from './chance.js'
import { DIAMOND, drawHeap, drawLoot } from './loot.js'
import {
  COLD, GOLD, Light, arch, boards, box, brickOf, candle, candlelight, glow, lanternlight, lettering, openDoor, pawn, shade, shutDoor, steps, styleAt, textured, write,
} from './masonry.js'
import { SIGN, fitWarren, layoutWarren } from './warren.js'

const SHARPEST = 2
const DOOR = { hall: 28, room: 11, shut: 22, end: 5 }
// How rough the edges of the earth are, and how wide and deep the arches of a ceiling are.
const ROUGH = 3
const VAULT = { span: 44, drop: 15 }
// The narrowest door that has room for the name of its move, and the smallest letters that can be read.
const NAMED = 13
const SMALLEST = 8

const isBurning = door => door.isOnWay || door.nodes.some(node => node.isCleared)
const heightOf = ({ nodes, width }, { isHall, scale }) =>
  !isHall ? DOOR.room * scale : nodes.length ? DOOR.hall : Math.min(DOOR.shut, 8 + 2 * width)

// The fires in a room, as { x, width, height }: behind its doors, or in the room itself if it has none.
function firesOf(room) {
  const { x, doors, nodes, scale } = room
  if (!doors.length) return nodes.some(node => node.isCleared) ? [{ x, width: DOOR.end, height: DOOR.room * scale }] : []
  return doors.filter(isBurning).map(door => ({ x: door.x, width: door.width, height: heightOf(door, room) }))
}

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
    box(context, 0, 0, width, height, textured(context, 'mud', 110))
    box(context, 0, 0, width, height, 'rgba(60,48,50,.3)')
    for (const room of rooms) this.#drawStairs(room)
    for (const room of rooms) this.#drawFrame(room)
    for (const room of rooms) this.#drawRoom(room, color)

    const placesOf = keys => [...new Set([...keys].map(placeOf).filter(Boolean))]
    const places = { gems: placesOf(gems), graves: placesOf(graves), trainee: way && placeOf(way) }
    this.#light.cast(context, { width, height, scale }, layer => {
      const dusk = layer.createLinearGradient(0, 0, 0, height)
      for (const [at, color] of [[0, '#6c6a86'], [0.5, '#5a5a7c'], [1, '#484a6e']]) dusk.addColorStop(at, color)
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

  // Steps between low walls, which are gilded along the way.
  #drawStairs({ stairs, depth, isOnWay, isHall }) {
    const { context } = this
    const { floor } = styleAt(depth)
    for (const { path, width } of stairs) {
      for (const [wide, style] of [[6, '#060407'], [3.4, isOnWay ? '#a8763a' : textured(context, 'brick', 24)]]) {
        context.beginPath()
        for (const { x, y } of path) context.lineTo(x, y)
        Object.assign(context, { lineWidth: width + wide, lineJoin: 'round', strokeStyle: style })
        context.stroke()
      }
      path.slice(1).forEach((to, i) => steps(context, path[i], to, width, { floor, tile: 30, tread: 2.6, dark: isOnWay || isHall ? 0 : 0.35 }))
    }
  }

  #drawFrame({ nodes, x, width, top, foot, bottom, isOnWay, isHall }) {
    const { context } = this
    const [left, right] = [x - width / 2, x + width / 2]
    const thick = isHall ? 5 : 2
    this.#dig(left - thick - 2, top - thick - 2, right + thick + 2, bottom + thick + 2, `edge ${nodes[0].key}`)
    const frame = [left - thick, top - thick, width + 2 * thick, bottom - top + 2 * thick]
    box(context, ...frame, textured(context, 'brick', 32, left, foot))
    if (isOnWay) box(context, ...frame, 'rgba(190,120,50,.4)')
  }

  #drawRoom(room, color) {
    const { x, width, top, foot, bottom, depth, isHall, doors } = room
    const { context } = this
    const { stones, floor, door: leaf } = styleAt(depth)
    const left = x - width / 2
    box(context, left, top, width, foot - top, textured(context, depth ? stones[0] : brickOf(color), 46, left, foot))
    shade(context, left, top, width, foot - top, [[0, 'rgba(4,3,8,.75)'], [0.45, 'rgba(4,3,8,.1)'], [1, 'rgba(4,3,8,.25)']])
    if (isHall) this.#drawVault(left, top, width)
    box(context, left, foot, width, bottom - foot, textured(context, floor, 26, left, foot, 0.5))
    shade(context, left, foot, width, bottom - foot, [[0, 'rgba(0,0,0,.65)'], [0.5, 'rgba(0,0,0,.05)'], [1, 'rgba(0,0,0,.4)']])
    for (const door of doors) {
      if (door.width <= 3) continue
      const height = heightOf(door, room)
      arch(context, door.x, foot, door.width, height, isHall && door.width > 12 ? 2.4 : 1, depth)
      if (door.nodes.length) openDoor(context, door.x, foot, door.width, height, '#020103', '#120b0a')
      else shutDoor(context, leaf, door.x, foot, door.width, height)
      if (door.isRefuted) boards(context, door.x, foot, door.width, height, 2)
    }
  }

  // A rough hole in the earth.
  #dig(left, top, right, bottom, seed) {
    const { context } = this
    const random = randomFrom(seed)
    const corners = [[left, top], [right, top], [right, bottom], [left, bottom]]
    context.beginPath()
    corners.forEach(([x, y], i) => {
      const [toX, toY] = corners[(i + 1) % 4]
      const count = Math.max(2, Math.round((Math.abs(toX - x) + Math.abs(toY - y)) / 7))
      for (let k = 0; k < count; k++) context.lineTo(mix(x, toX, k / count) + ROUGH * (random() - 0.5), mix(y, toY, k / count) + ROUGH * (random() - 0.5))
    })
    context.closePath()
    context.fillStyle = '#050305'
    context.fill()
  }

  #drawVault(left, top, width) {
    const { context } = this
    const count = Math.max(2, Math.round(width / VAULT.span))
    const span = width / count
    context.beginPath()
    context.moveTo(left, top)
    for (let i = 0; i < count; i++) {
      context.lineTo(left + i * span, top + VAULT.drop)
      context.quadraticCurveTo(left + (i + 0.5) * span, top - 9, left + (i + 1) * span, top + VAULT.drop)
    }
    context.lineTo(left + width, top)
    context.closePath()
    Object.assign(context, { fillStyle: textured(context, 'brick', 30, left, top), strokeStyle: 'rgba(0,0,0,.75)', lineWidth: 1.4 })
    context.fill()
    context.stroke()
  }

  // The light of the fires behind doors falls on the stone and the earth around them.
  #shine(layer, rooms, { gems, graves, trainee }, color) {
    const [{ x, top, foot, width }] = rooms
    lanternlight(layer, x, foot - 20, width * 0.55, 0.5, 0.3)
    if (color === 'b') box(layer, x - width / 2, top, width, foot - top, 'rgba(150,150,190,.3)')
    for (const room of rooms) {
      for (const { x } of firesOf(room)) candlelight(layer, x, room.foot - 8, room.isHall ? 74 : 30, 0.95)
      if (!room.isOnWay) continue
      const path = room.stairs.map(stair => stair.path).reduce((a, b) => (Math.abs(b.at(-1).x - room.x) < Math.abs(a.at(-1).x - room.x) ? b : a))
      for (const { x, y } of path) lanternlight(layer, x, y, 26, 0.5)
    }
    for (const { x, foot } of gems) glow(layer, x, foot - 6, 44, COLD, 0.9)
    for (const { x, foot } of graves) candlelight(layer, x, foot - 4, 40, 0.9)
    if (trainee) lanternlight(layer, trainee.x, trainee.foot - 8, 70, 0.9)
  }

  // What the dark does not dim: fire behind the doors to rooms that are clear and along the way, and the names of moves.
  #drawLights(room) {
    const { context } = this
    const { foot, isHall, doors } = room
    for (const door of doors) if (door.nodes.length && !isBurning(door)) openDoor(context, door.x, foot, door.width, heightOf(door, room), 'rgba(0,0,0,0)', '#2b3350')
    for (const { x, width, height } of firesOf(room)) {
      openDoor(context, x, foot, width, height, '#8a3d12', '#ffc873')
      context.save()
      context.globalCompositeOperation = 'lighter'
      glow(context, x, foot + 2, isHall ? 24 : 9, GOLD, 0.5, 0.3)
      context.restore()
    }
    if (!isHall) return
    for (const door of doors) {
      if (!door.nodes.length || door.width < NAMED) continue
      if (isBurning(door)) for (const side of [-1, 1]) candle(context, door.x + side * (door.width / 2 + 5), foot - 21, 0.75)
      write(context, door.nodes[0].san, door.x, foot - 11, { size: 15, room: door.width - 1, color: isBurning(door) ? '#ffe9bd' : '#b9b4c8' })
    }
  }

  // Signs are cut into the wall over the doors. On the way they are gilded.
  #drawSign({ sign, x, width, top, scale, isHall, isOnWay }) {
    if (!sign) return
    const { context } = this
    const full = isHall ? SIGN.hall : SIGN.size * scale
    const size = Math.min(full, full * (width - 6) / this.#widthOf(sign, full))
    if (size < SMALLEST) return
    const y = top + (isHall ? 14 : 7 * scale)
    const wide = this.#widthOf(sign, size)
    Object.assign(context, { textAlign: 'center', textBaseline: 'middle' })
    box(context, x - wide / 2 - 2, y - size / 2, wide + 4, size, isOnWay ? 'rgba(24,12,6,.72)' : 'rgba(12,8,10,.4)')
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
