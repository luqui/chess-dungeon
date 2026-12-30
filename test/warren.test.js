import test from 'node:test'
import assert from 'node:assert/strict'
import { STAIR, TALLEST, arrange, explored, fitWarren, layoutWarren } from '../warren.js'
import { boardAt, turnOf } from '../book.js'
import { at, seeded } from './fixture.js'
import { book, walker } from './walker.js'

const widthOf = (text, size) => 0.45 * size * text.length
const nameOf = key => book.name(key)
const warrens = []
for (const width of [330, 520]) for (const color of ['w', 'b']) for (const [games, longest] of [[0, 0], [1, 60], [8, 16], [30, 50], [60, 16], [250, 16]]) {
  const { castle, line } = walker(games + 3, games, { color, wander: 0.1, longest, beyond: true })
  const nodes = explored(castle)
  const way = games ? at(...line) : null
  warrens.push({ name: `${games} games, ${color}, ${width}`, nodes, way, width, ...layoutWarren(nodes, { width, way, nameOf, widthOf }) })
}

test('every hall that was found is in the picture once, and lower the deeper it is', () => {
  for (const { name, nodes, rooms, width, height, placeOf } of warrens) {
    assert.ok(height <= TALLEST, `${name}: ${height} high`)
    assert.deepEqual(rooms.flatMap(room => room.nodes.flatMap(n => n.members.map(m => m.key))).sort(), [...nodes.keys()].sort(), name)
    for (const { key, parent } of nodes.values()) if (parent && placeOf(key) !== placeOf(parent.key)) assert.ok(placeOf(parent.key).bottom < placeOf(key).top, `${name}: a stair leads down`)
    for (const room of rooms) {
      assert.ok(room.x - room.width / 2 >= 0 && room.x + room.width / 2 <= width + 1e-6 && room.foot < height, name)
      for (const door of room.doors) assert.ok(Math.abs(door.x - room.x) + door.width / 2 <= room.width / 2 + 1e-6, `${name}: doors are in the wall`)
    }
  }
})

test('a castle fits in a picture of any height, and is as large as it can be there', () => {
  for (const { name, nodes, way, width, height: natural } of warrens) for (const height of [40, 75, 130, 200, 290, 350, TALLEST]) {
    const { zoom, rooms, ...layout } = fitWarren(nodes, { width, height, way, nameOf, widthOf })
    assert.ok(layout.height * zoom <= height + 1e-6 && Math.abs(layout.width * zoom - width) < 1e-6, `${name}, ${height}`)
    assert.equal(new Set(rooms.flatMap(room => room.nodes.flatMap(node => node.members))).size, nodes.size)
    if (natural <= height) assert.deepEqual([zoom, layout.height], [1, natural])
    else assert.ok(layout.height * zoom > height * 0.8, `${name}, ${height}: ${layout.height * zoom} is used`)
  }
})

test('refuted moves are boarded up from afar too, in every hall that shows its doors', () => {
  const { castle, dungeon } = walker(9, 8)
  for (const { key } of explored(castle).values()) if (turnOf(key) === 'w') dungeon.refute(key, boardAt(key).moves({ verbose: true })[0].lan)
  const { rooms } = layoutWarren(explored(castle), { width: 520, nameOf, widthOf })
  const halls = rooms.filter(room => room.isHall)
  assert.ok(halls.some(({ nodes: [{ key }] }) => turnOf(key) === 'w'))
  for (const { nodes: [{ key }], doors } of halls) assert.equal(doors.filter(d => d.isRefuted).length, dungeon.refuted(key).length)
})

test('rooms do not overlap', () => {
  for (const { name, rooms } of warrens) {
    for (const row of Map.groupBy(rooms, room => room.row).values()) {
      row.forEach((room, i) => {
        const last = row[i - 1]
        if (!last) return
        assert.ok(room.x - last.x >= (room.width + last.width) / 2 - 1e-6, `${name}, row ${room.row}`)
      })
    }
  }
})

test('rooms at the same depth are level, but for the deepest, which are only nearly so', () => {
  let uneven = 0
  for (const { name, rooms } of warrens) for (const [index, row] of Map.groupBy(rooms, room => room.row)) {
    const feet = row.map(({ foot }) => foot)
    const spread = Math.max(...feet) - Math.min(...feet)
    if (index <= 2) assert.ok(spread < 1e-6, `${name}, row ${index}: ${spread} apart`)
    else assert.ok(spread < (row[0].foot - row[0].top) / 2, `${name}, row ${index}: ${spread} apart`)
    uneven = Math.max(uneven, spread)
  }
  assert.ok(uneven > 2)
})

// Where a flight of stairs is at some height.
function acrossAt(path, y) {
  const i = Math.max(1, path.findIndex(point => point.y >= y))
  const [a, b] = [path[i - 1], path[i]]
  return a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y)
}

test('stairs lead from a door straight down to a room, without crossing', () => {
  for (const { name, rooms, width } of warrens) for (const row of Map.groupBy(rooms, room => room.row).values()) {
    const paths = row.flatMap(({ stairs, x, top, width: wide }) => stairs.map(stair => {
      const end = stair.path.at(-1)
      assert.ok(end.y === top && Math.abs(end.x - x) + stair.width / 2 <= wide / 2 + 1e-6, `${name}: a stair ends at its room`)
      for (const point of stair.path) assert.ok(point.x - stair.width / 2 >= 0 && point.x + stair.width / 2 <= width, `${name}: a stair is in the picture`)
      return stair.path
    }))
    paths.forEach((path, i) => {
      path.slice(1).forEach((point, k) => assert.ok(point.y > path[k].y, `${name}: a stair leads down`))
      assert.ok(path.slice(1).filter((point, k) => point.x !== path[k].x).length <= 1, `${name}: a stair leans once`)
      const last = paths[i - 1]
      if (!last) return
      for (const { y } of [...path, ...last]) {
        if (y < Math.max(path[0].y, last[0].y) || y > Math.min(path.at(-1).y, last.at(-1).y)) continue
        assert.ok(acrossAt(path, y) >= acrossAt(last, y) - 1e-6, `${name}: stairs do not cross`)
      }
    })
  }
})

test('a flight of stairs is as narrow as the door that it leaves and the room that it leads to, however wide that is', () => {
  for (const { name, rooms } of warrens) for (const { stairs, row, width } of rooms) for (const stair of stairs) {
    const doors = rooms.filter(room => room.row === row - 1).flatMap(room => room.doors.filter(({ x }) => x === stair.path[0].x))
    assert.ok(stair.width > 0 && stair.width <= Math.min(STAIR, width, ...doors.map(door => door.width)), `${name}, row ${row}: ${stair.width} wide`)
  }
})

test('the way to a hall is marked all along, and signs fit and are there once', () => {
  let signs = 0
  for (const { name, nodes, way, rooms, placeOf } of warrens) {
    const marked = new Set(rooms.filter(room => room.isOnWay))
    const onWay = new Set()
    for (let node = nodes.get(way); node; node = node.parent) onWay.add(placeOf(node.key))
    assert.deepEqual(marked, onWay, name)
    const named = rooms.filter(room => room.sign)
    assert.equal(new Set(named.map(room => room.sign)).size, named.length, name)
    for (const room of named) if (!room.isHall) assert.ok(widthOf(room.sign, 11) <= room.width)
    signs = Math.max(signs, named.length)
  }
  assert.ok(signs >= 6)
})

test('numbers are arranged in order and apart, and none could be nearer to its place', () => {
  const random = seeded(5)
  const cost = (xs, wanted) => xs.reduce((total, x, i) => total + (x - wanted[i]) ** 2, 0)
  for (let round = 0; round < 200; round++) {
    const wanted = Array.from({ length: 1 + Math.floor(random() * 12) }, () => random() * 100)
    const gaps = wanted.slice(1).map(() => random() * 8)
    const xs = arrange(wanted, gaps, 0, 100)
    const isValid = list => list.every((x, i) => x >= -1e-9 && x <= 100 + 1e-9 && (!i || x - list[i - 1] >= gaps[i - 1] - 1e-9))
    assert.ok(isValid(xs))
    for (let i = 0; i < 40; i++) {
      const from = Math.floor(random() * xs.length)
      const to = from + 1 + Math.floor(random() * (xs.length - from))
      const shift = random() - 0.5
      const other = xs.map((x, k) => (k >= from && k < to ? x + shift : x))
      if (isValid(other)) assert.ok(cost(other, wanted) >= cost(xs, wanted) - 1e-9)
    }
  }
})
