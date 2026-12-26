// How long after a touch its events may still come.
const TOUCH_MS = 700

// Reports pointing at an element as `preview(target)` and `act(target)`, where
// `targetAt(x, y)` tells what is there and `same(a, b)` compares two of them. A mouse
// previews by hovering and acts by a click. A finger previews by a tap, and acts by another.
export function watchPointer(element, { targetAt, same, preview, act }) {
  let shown = null
  const show = target => {
    if (same(shown, target)) return
    preview(target)
    shown = target
  }
  // Some browsers follow a tap by the events of a mouse.
  let touchedAt = -Infinity
  const isMouse = e => e.pointerType === 'mouse' && performance.now() - touchedAt > TOUCH_MS
  for (const type of ['touchstart', 'touchend']) {
    element.addEventListener(type, () => { touchedAt = performance.now() }, { passive: true })
  }
  element.addEventListener('pointermove', e => { if (isMouse(e)) show(targetAt(e.clientX, e.clientY)) })
  element.addEventListener('pointerleave', e => { if (isMouse(e)) show(null) })
  element.addEventListener('click', e => {
    const target = targetAt(e.clientX, e.clientY)
    const ready = isMouse(e) || same(shown, target)
    if (!target || !ready) return show(target)
    shown = null
    act(target)
  })
  return { forget: () => { shown = null } }
}
