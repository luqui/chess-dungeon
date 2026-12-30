import test from 'node:test'
import assert from 'node:assert/strict'
import { HallsView } from '../hallsview.js'
import { GOLD } from '../masonry.js'
import { GOOD, GREAT } from '../merit.js'
import { walker } from './walker.js'

// A page without a browser. What is drawn is thrown away, but for the texts, whose places are kept, and the boxes.
function fakePage(panel) {
  let [frame, timer, now, texts, boxes, made] = [null, null, 0, [], [], 0]
  const gradient = { addColorStop() {} }
  function contextOf(canvas) {
    const stack = []
    let shift = { x: 0, y: 0, scale: 1 }
    const known = {
      canvas, globalAlpha: 1,
      save: () => stack.push(shift), restore: () => { shift = stack.pop() },
      setTransform: scale => { shift = { x: 0, y: 0, scale } },
      translate: (x, y) => { shift = { ...shift, x: shift.x + x, y: shift.y + y } },
      measureText: text => ({ width: 8 * text.length }),
      fillText: (text, x, y) => texts.push({ text, x: (x + shift.x) * shift.scale, y: (y + shift.y) * shift.scale }),
      fillRect: (x, y, width) => boxes.push({ style: known.fillStyle, width }),
      createLinearGradient: () => gradient, createRadialGradient: () => gradient,
    }
    return new Proxy(known, { get: (own, name) => own[name] ?? (() => {}) })
  }
  const makeCanvas = () => { made++; const canvas = {}; canvas.getContext = () => (canvas.context ??= contextOf(canvas)); return canvas }
  Object.assign(globalThis, {
    window: { devicePixelRatio: 1 }, document: { createElement: makeCanvas }, matchMedia: () => ({ matches: false }),
    ResizeObserver: class { observe() {} }, requestAnimationFrame: draw => { frame = draw; return 1 },
    setTimeout: (act, ms) => { timer = { act, at: now + ms }; return 1 }, clearTimeout: () => { timer = null },
  })
  const canvas = makeCanvas()
  return {
    element: { querySelector: () => canvas, getBoundingClientRect: () => panel, getClientRects: () => [panel] },
    // Draws frames for a while, and returns the texts in the last one.
    run(ms) {
      for (; ms > 0 && frame; ms -= 20) {
        const draw = frame
        frame = null
        texts = []
        boxes = []
        draw(now += 20)
      }
      return texts
    },
    // The boxes in the last frame, as { style, width }.
    get boxes() { return boxes },
    // How many canvases there were ever.
    get made() { return made },
    // Lets time pass, with its timers. Returns how many frames were drawn.
    pass(ms) {
      let drawn = 0
      for (const end = now + ms; now < end;) {
        now += 20
        if (timer?.at <= now) {
          const { act } = timer
          timer = null
          act()
        }
        if (!frame) continue
        const draw = frame
        frame = null
        draw(now)
        drawn++
      }
      return drawn
    },
  }
}

const { setTimeout, clearTimeout } = globalThis
test.afterEach(() => Object.assign(globalThis, { setTimeout, clearTimeout }))

const boxAt = (left, top, width, height) => ({ left, top, x: left, y: top, width, height })
const SCREENS = {
  phone: [boxAt(0, 474, 390, 370), boxAt(14, 560, 361, 250)],
  'short phone': [boxAt(0, 474, 390, 190), boxAt(14, 560, 361, 70)],
  desktop: [boxAt(800, 124, 460, 675), boxAt(815, 210, 430, 560)],
}

// Shows halls of a castle in a view, whose clear part is at a place on the page.
const showing = (view, castle, place) => (line, more = {}) =>
  view.show({ line, castle, doorsOf: (moves, taken) => castle.doors(moves, taken), focus: { getBoundingClientRect: () => place }, ...more })

test('the trainee may walk on by moves that nobody knew of, and back again', () => {
  const [panel, clearing] = SCREENS.phone
  const page = fakePage(panel)
  const view = new HallsView(page.element)
  const { castle } = walker(1, 0)
  const show = line => {
    showing(view, castle, clearing)(line)
    return page.run(300).map(({ text }) => text)
  }
  show([])
  assert.ok(show(['a2a4']).includes('a4'))
  assert.ok(show(['a2a4', 'h7h5']).includes('h5'))
  assert.ok(show(['a2a4']).includes('a4'))
  show(['h2h4'])
  assert.ok(show(['h2h4']).includes('h4'))
})

test('each door that pays gold has a line of it on its sill, which is longer for more, and no other door has', () => {
  const [panel, clearing] = SCREENS.phone
  const page = fakePage(panel)
  const { castle } = walker(1, 0)
  const goldFor = loot => {
    const view = new HallsView(page.element)
    showing(view, { color: castle.color, doors: (...asked) => castle.doors(...asked).map(door => ({ ...door, loot })) }, clearing)([])
    page.run(300)
    const lines = page.boxes.filter(({ style }) => String(style).startsWith(`rgba(${GOLD},`))
    return { count: lines.length, width: lines[0]?.width ?? 0 }
  }
  const [nothing, good, great] = [0, GOOD, GREAT].map(goldFor)
  assert.deepEqual([nothing.count, good.count, great.count], [0, castle.doors([]).length, castle.doors([]).length])
  assert.ok(good.width > 0 && good.width < 0.6 * great.width, `${good.width} and ${great.width}`)
})

test('what stands still is painted once, and not again on a way that was walked before', () => {
  const [panel, clearing] = SCREENS.phone
  const page = fakePage(panel)
  const { castle } = walker(1, 0)
  const show = showing(new HallsView(page.element), castle, clearing)
  const wander = () => {
    const before = page.made
    for (const line of [[], ['a2a4'], ['a2a4', 'h7h5'], ['a2a4'], []]) {
      show(line)
      page.run(1500)
    }
    return page.made - before
  }
  assert.ok(wander() > 0)
  wander()
  assert.equal(wander(), 0)
})

test('the map waits while its place on the page is hidden', () => {
  const [panel, clearing] = SCREENS.phone
  const page = fakePage(panel)
  const view = new HallsView(page.element)
  const { castle } = walker(1, 0)
  const drawnIn = place => {
    showing(view, castle, place)(['a2a4'])
    return page.run(300).length > 0
  }
  assert.deepEqual([clearing, boxAt(0, 0, 0, 0), clearing].map(drawnIn), [true, false, true])
})

test('the flames burn for a while after anything happens, and then the map costs nothing', () => {
  const [panel, clearing] = SCREENS.phone
  const page = fakePage(panel)
  const view = new HallsView(page.element)
  const { castle } = walker(1, 0)
  const show = showing(view, castle, clearing)
  show([])
  const stirs = { arrive: () => show(['a2a4']), sidle: () => view.sidle(1), point: () => view.highlight({ back: true }) }
  for (const [name, stir] of Object.entries(stirs)) {
    stir()
    page.pass(2000)
    assert.ok(page.pass(1000) > 5, `${name}: the flames burn`)
    page.pass(20000)
    assert.equal(page.pass(60000), 0, `${name}: all is still`)
  }
})

test('on the way to town the trainee climbs out of view, step by step, and starts at the stair the next time', async () => {
  for (const [panel, clearing] of Object.values(SCREENS)) {
    const page = fakePage(panel)
    const view = new HallsView(page.element)
    const { castle } = walker(1, 0)
    const show = showing(view, castle, clearing)
    const isDone = async promise => { let done = false; promise.then(() => { done = true }); await new Promise(setImmediate); return done }
    show(['a2a4'])
    page.run(3000)
    show([])
    const climb = view.ascend()
    const heights = []
    for (let i = 0; i < 250 && !await isDone(climb); i++) {
      page.run(20)
      heights.push(view.trainee.y)
    }
    assert.ok(await isDone(climb), 'they arrive')
    assert.ok(heights.at(-1) < 0, 'above the view')
    const [first, ...rest] = heights.slice(heights.findLastIndex((y, i) => i && y > heights[i - 1]) + 1)
    assert.ok(rest.length > 20)
    rest.reduce((last, y) => { assert.ok(y <= last && last - y < 25, `from ${last} to ${y}`); return y }, first)
    show([])
    page.run(100)
    assert.ok(view.trainee.y > 0 && view.facing === null)
    const cut = view.ascend()
    page.run(100)
    assert.equal(await isDone(cut), false)
    show(['h2h4'])
    assert.ok(await isDone(cut), 'nobody waits for a climb that is cut short')
  }
})

test('a portal opens beside the hall, smoothly, and is in the clear with all of the doors on every screen', () => {
  let widest = 0
  for (const [name, [panel, clearing]] of Object.entries(SCREENS)) {
    const page = fakePage(panel)
    const { castle, lines } = walker(6, 12, { wander: 0.1 })
    const view = new HallsView(page.element)
    const doorsOf = (line, taken) => castle.doors(line, taken)
    const show = (line, hasPortal) => showing(view, castle, clearing)(line, { hasPortal })
    for (const whole of lines.slice(0, 5)) for (let ply = 1; ply <= whole.length; ply++) {
      const line = whole.slice(0, ply)
      const context = `${name}, ${line.join(' ')}`
      show(line, null)
      page.run(ply === 1 ? 9000 : 2500)
      const isPortal = (x, y) => !!view.stepAt(x, y)?.portal
      const row = () => Array.from({ length: Math.ceil(clearing.width) }, (_, i) => clearing.left + i)
      const top = () => panel.top + (view.view.foot - 20) * view.view.scale
      assert.ok(!row().some(x => isPortal(x, top())), context)
      show(line, true)
      const doors = doorsOf(line)
      const signsIn = texts => (doors.length ? texts.slice(-doors.length) : [])
      let last = signsIn(page.run(20))
      for (let i = 0; i < 48; i++) {
        const now = signsIn(page.run(20))
        now.forEach(({ x }, j) => assert.ok(Math.abs(x - last[j].x) < 8, `${context}: a jump of ${x - last[j].x}`))
        last = now
      }
      widest = Math.max(widest, doors.length)
      const place = row().filter(x => isPortal(x, top()))
      assert.ok(place.length >= Math.min(24, clearing.height / 5), `${context}: ${place.length}`)
      last.forEach(({ x, y }, i) => {
        assert.ok(panel.left + x > clearing.left && panel.left + x < clearing.left + clearing.width, context)
        assert.deepEqual(view.stepAt(panel.left + x, panel.top + y), view.halls.stepBy(doors[i]), context)
      })
      const [bay, portal] = [view.halls.at(line).bay, view.halls.portalOf(line)]
      const outwards = Math.sign(portal.x - bay.x)
      doors.forEach(() => view.sidle(outwards))
      assert.deepEqual(view.sidle(outwards), { portal: true }, 'the keys lead there too')
      show(line, false)
      page.run(1500)
      assert.equal(view.halls.portalOf(line), null)
    }
  }
  assert.ok(widest > 6)
})

test('nobody waits for a climb that cannot be seen', async () => {
  const [panel, clearing] = SCREENS.phone
  const { castle } = walker(1, 0)
  for (const [place, matches] of [[clearing, true], [boxAt(0, 0, 0, 0), false]]) {
    const view = new HallsView(fakePage(panel).element)
    globalThis.matchMedia = () => ({ matches })
    showing(view, castle, place)([])
    await view.ascend()
  }
})

test('the trainee walks along the doors of a hall, and comes back up by the one they took', () => {
  const [panel, clearing] = SCREENS.desktop
  const page = fakePage(panel)
  let view
  const { castle, lines } = walker(6, 12, { wander: 0.1 })
  const show = line => {
    showing(view, castle, clearing)(line)
    page.run(3000)
  }
  for (const line of lines) for (let ply = 0; ply < line.length; ply++) {
    const here = line.slice(0, ply)
    view = new HallsView(page.element)
    show(here)
    assert.equal(view.facing, null, 'they arrive at the stair')
    const doors = view.halls.at(here).doors
    const isStairLeft = view.halls.at(here).bay.x < doors[0].x
    const [away, back] = isStairLeft ? [1, -1] : [-1, 1]
    const steps = (isStairLeft ? doors : doors.toReversed()).map(d => view.halls.stepBy(d))
    assert.deepEqual(doors.map(() => view.sidle(away)), steps)
    assert.deepEqual([view.sidle(away), view.facing], [steps.at(-1), steps.at(-1)], 'the wall stops them')
    doors.forEach(() => view.sidle(back))
    assert.equal(view.facing, null)
    show(line.slice(0, ply + 1))
    show(here)
    assert.deepEqual(view.facing, { uci: line[ply] })
  }
})

test('on every screen each door is in the clear and does what its sign says, and all that is above leads one step back', () => {
  for (const [name, [panel, clearing]] of Object.entries(SCREENS)) {
    const page = fakePage(panel)
    const view = new HallsView(page.element)
    const { castle, lines } = walker(6, 12, { wander: 0.1 })
    const doorsOf = line => castle.doors(line)
    for (const whole of lines) for (let ply = 0; ply <= whole.length; ply++) {
      const line = whole.slice(0, ply)
      const context = `${name}, ${line.join(' ')}`
      showing(view, castle, clearing)(line)
      const texts = page.run(15000)
      const doors = doorsOf(line)
      const signs = doors.length ? texts.slice(-doors.length) : []
      assert.deepEqual(signs.map(s => s.text), doors.map(d => (d.isHidden ? '?' : d.san)), context)
      signs.forEach(({ x, y }, i) => {
        const [left, top] = [panel.left + x, panel.top + y]
        assert.ok(left > clearing.left && left < clearing.left + clearing.width && top > clearing.top - 1 && top < clearing.top + clearing.height, context)
        assert.deepEqual(view.stepAt(left, top), view.halls.stepBy(doors[i]), context)
      })
      const highest = Math.min(...signs.map(s => s.y))
      const back = { back: true }
      for (let x = 5; x < panel.width && signs.length; x += 40) {
        for (let y = 0; y < highest - 60; y += 30) assert.deepEqual(view.stepAt(panel.left + x, panel.top + y), back, context)
      }
    }
  }
})

test('flames slow down before they rest, and go on from where they were', () => {
  const [panel, clearing] = SCREENS.phone
  const page = fakePage(panel)
  const frames = []
  const view = new HallsView(page.element, { onDraw: (now, seconds) => frames.push({ now, seconds }) })
  const show = showing(view, walker(1, 0).castle, clearing)
  show([])
  page.pass(20000)
  const speeds = frames.slice(1).map(({ now, seconds }, i) => (seconds - frames[i].seconds) * 1000 / (now - frames[i].now))
  assert.ok(Math.max(...speeds) > 0.95 && speeds.at(-1) < 0.15, `from ${Math.max(...speeds)} to ${speeds.at(-1)}`)
  speeds.slice(1).forEach((speed, i) => assert.ok(speed <= speeds[i] + 1e-6 && speeds[i] - speed < 0.2, `from ${speeds[i]} to ${speed}`))
  const { seconds: rested } = frames.at(-1)
  show(['a2a4'])
  frames.length = 0
  page.pass(200)
  assert.ok(frames[0].seconds >= rested && frames[0].seconds - rested <= 0.1, `they jump by ${frames[0].seconds - rested} s`)
})

test('the ways back and to dropped loot are where pointing at them means just that', () => {
  for (const [screen, [panel, clearing]] of Object.entries(SCREENS)) for (let seed = 1; seed <= 12; seed++) {
    const page = fakePage(panel)
    const view = new HallsView(page.element)
    const { castle, line } = walker(seed, 12)
    const place = line.slice(0, seed % 5)
    const marked = { color: castle.color, doors: (...asked) => castle.doors(...asked).map((door, i, all) => ({ ...door, dropped: door === all.findLast(({ isHidden }) => !isHidden) ? 3 : 0 })) }
    showing(view, marked, clearing)(place)
    page.run(3000)
    const stepIn = ({ left, right, top, bottom }) => view.stepAt((left + right) / 2, (top + bottom) / 2)
    const context = `${screen}, seed ${seed}`
    assert.deepEqual(stepIn(view.wayBack), { back: true }, context)
    assert.equal(!!view.wayToLoot, view.marksLoot, context)
    if (view.marksLoot) assert.equal(stepIn(view.wayToLoot).dropped, 3, context)
  }
})
