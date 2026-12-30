import test from 'node:test'
import assert from 'node:assert/strict'
import { ease } from '../blend.js'
import { BRILLIANT } from '../merit.js'
import { BAY, DOOR, FLOOR, HEAP, Halls, PITCH, STAIR, WALL, WIDEST } from '../halls.js'
import { Walk, route } from '../walk.js'
import { seeded } from './fixture.js'
import { walker } from './walker.js'

const WIDTH = 361
const hallsOf = (castle, ways) => new Halls((line, taken) => castle.doors(line, taken), ways)

// Calls back for every hall on the lines of some people, as (halls, line).
function everyHall(visit) {
  for (const color of ['w', 'b']) for (let seed = 1; seed <= 6; seed++) {
    const { castle, lines } = walker(seed, 14, { color, wander: 0.15 })
    const halls = hallsOf(castle, lines)
    for (const line of lines) for (let ply = 0; ply <= line.length; ply++) visit(halls, line.slice(0, ply))
  }
}

test('from every hall, all of its doors and the way back are in view', () => {
  let widest = 0
  everyHall((halls, line) => {
    const { x, y } = halls.aim(line, WIDTH)
    const isIn = ({ x: middle, width }) => Math.abs(middle - x) + width / 2 <= WIDTH / 2
    const hall = halls.at(line)
    widest = Math.max(widest, 2 * hall.half)
    assert.equal(y, line.length * PITCH, 'each move leads one level down')
    assert.ok(hall.doors.every(isIn) && isIn({ ...hall.bay, width: BAY }), line.join(' '))
    if (line.length) assert.ok(isIn(hall.stair), `the way back from ${line.join(' ')}`)
  })
  assert.ok(widest > 300 && widest <= WIDEST + 1e-6)
})

test('the doors of a hall are apart from each other and from the stair, which is where the hall begins', () => {
  everyHall((halls, line) => {
    const { doors, bay, sections, stair, x, half } = halls.at(line)
    const parts = [{ x: bay.x, width: BAY - 6 }, ...doors].sort((a, b) => a.x - b.x)
    parts.forEach((part, i) => assert.ok(!i || part.x - parts[i - 1].x >= (part.width + parts[i - 1].width) / 2, line.join(' ')))
    assert.ok(parts[0] === parts.find(p => p.x === bay.x) || parts.at(-1).x === bay.x, 'the stair is at an end')
    const joints = [...sections].sort((a, b) => a.from - b.from)
    joints.forEach((s, i) => assert.ok(!i || Math.abs(s.from - joints[i - 1].to) < 1e-6))
    assert.ok(Math.abs(joints[0].from - (x - half)) < 1e-6 && Math.abs(joints.at(-1).to - (x + half)) < 1e-6)
    if (stair) assert.ok(Math.abs(stair.x - bay.x) <= BAY, 'the stair leads there')
  })
})

test('additions go at the end away from the stair, one after the other, and all else stays where it was', () => {
  let count = 0
  everyHall((halls, line) => {
    const door = uci => ({ uci, isAddition: true })
    const additions = ['one', 'two'].map(door)
    const before = halls.at(line)
    if (before.doors.length > 7) return
    const isHere = other => other.join() === line.join()
    const after = new Halls((other, taken) => [...halls.doorsOf(other, taken), ...(isHere(other) ? additions : [])], halls.ways).at(line)
    const fromStair = ({ doors, bay }) => new Map(doors.map(({ uci, x }) => [uci, Math.abs(x - bay.x)]).sort((a, b) => a[1] - b[1]))
    const [old, now] = [before, after].map(fromStair)
    for (const [uci, distance] of old) assert.ok(Math.abs(now.get(uci) - distance) < 1e-6, line.join(' '))
    assert.deepEqual([...now.keys()].slice(-2), ['one', 'two'])
    count++
  })
  assert.ok(count > 100)
})

test('pointing at a door means that door, and pointing anywhere above means one step back', () => {
  const random = seeded(77)
  everyHall((halls, line) => {
    const { x, y, half, doors, bay } = halls.at(line)
    for (const door of doors) {
      for (const height of [-WALL + 8, -10, FLOOR - 2, FLOOR + STAIR / 2]) {
        assert.deepEqual(halls.stepAt(line, { x: door.x, y: y + height }), door.isHidden ? { fog: true, isBrilliant: door.loot === BRILLIANT } : { uci: door.uci })
      }
    }
    const back = { back: true }
    assert.deepEqual(halls.stepAt(line, { x: bay.x, y: y - 10 }), back)
    for (let i = 0; i < 5; i++) assert.deepEqual(halls.stepAt(line, { x: x + 400 * (random() - 0.5), y: y - WALL - 5 - 200 * random() }), back)
    if (line.length) assert.deepEqual(halls.stepAt(line, { x: halls.at(line.slice(0, -1)).doors[0].x, y: y - PITCH - 5 }), back, 'whichever door is there')
    assert.equal(halls.stepAt(line, { x: x + half + 40, y }), null)
  })
})

test('every door can be entered, unless its move is still to be found', () => {
  const doorsOf = () => [{ uci: 'e2e4', isOpen: true }, { uci: 'g2g4', isRefuted: true }, { uci: 'd2d4', isHidden: true }, { uci: 'c2c4' }]
  const halls = new Halls(doorsOf, [])
  const steps = halls.at([]).doors.map(({ x }) => halls.stepAt([], { x, y: -10 }))
  assert.deepEqual(steps, [{ uci: 'e2e4' }, { uci: 'g2g4' }, { fog: true, isBrilliant: false }, { uci: 'c2c4' }])
})

test('the heap over a door leads all the way down to the loot, unless the door is shut', () => {
  const doorsOf = () => [{ uci: 'e2e4', isOpen: true, depthOfGrave: 5 }, { uci: 'd2d4', isHidden: true, depthOfGrave: 3 }, { uci: 'c2c4', isOpen: true, depthOfGrave: null }]
  for (const line of [[], ['e2e4']]) {
    const halls = new Halls(doorsOf, [['e2e4']])
    const pointAt = height => halls.at(line).doors.map(({ x, foot }) => halls.stepAt(line, { x, y: foot + height }))
    const [open, shut, unmarked] = pointAt(-DOOR.height - HEAP.above)
    assert.deepEqual([open, shut, unmarked?.depthOfGrave], [{ uci: 'e2e4', depthOfGrave: 5 }, { fog: true, isBrilliant: false }, undefined])
    assert.deepEqual(pointAt(-10), [{ uci: 'e2e4' }, { fog: true, isBrilliant: false }, { uci: 'c2c4' }])
  }
})

test('a route goes one move at a time, by the hall where two lines part', () => {
  assert.deepEqual(route(['a', 'b', 'c'], ['a', 'd']), [['a', 'b', 'c'], ['a', 'b'], ['a'], ['a', 'd']])
  assert.deepEqual(route(['a'], ['a']), [['a']])
})

test('nobody ever jumps while they walk, wherever they are told to go next, and they get there', () => {
  const random = seeded(11)
  const { castle, lines: whole } = walker(4, 20)
  const lines = whole.map(line => line.slice(0, 3))
  const halls = hallsOf(castle, lines)
  const walk = new Walk(700)
  const middle = () => {
    const { from, to, part } = walk.place
    const [a, b] = [from, to].map(line => halls.aim(line, WIDTH))
    return { x: a.x + (b.x - a.x) * ease(part), y: a.y + (b.y - a.y) * ease(part) }
  }
  let line = []
  walk.go(line)
  let last = middle()
  for (let i = 0; i < 200; i++) {
    const other = lines[Math.floor(random() * lines.length)]
    // Mostly a move or two on or back, as in play.
    const next = random() < 0.7 ? line.slice(0, Math.max(0, line.length - 1 - Math.floor(random() * 2))) : other.slice(0, 3)
    line = random() < 0.4 && lines.some(l => l.length > line.length && l.slice(0, line.length).join() === line.join())
      ? lines.find(l => l.length > line.length && l.slice(0, line.length).join() === line.join()).slice(0, line.length + 1) : next
    walk.go(line)
    for (let left = random() * 1500; left > 0; left -= 2) {
      walk.advance(2)
      const now = middle()
      assert.ok(Math.hypot(now.x - last.x, now.y - last.y) < 8, `a jump of ${Math.hypot(now.x - last.x, now.y - last.y)} to ${line}`)
      last = now
    }
  }
  walk.advance(10000)
  assert.ok(walk.isDone)
  assert.deepEqual(walk.place.to, line)
  const far = Array.from({ length: 40 }, (_, i) => `${i}`)
  walk.go(far)
  assert.ok(walk.isDone, 'a far place is reached at once')
})
