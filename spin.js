const SPIN_MS = 800

const isStill = matchMedia('(prefers-reduced-motion: reduce)')

// Turns a chessboard on an `element` around its middle, with the pieces upright, until `side` is at the bottom. It takes its turn among
// the moves that the board shows. Resolves once it is done.
export function spinTo(board, element, side) {
  const { view, positionAnimationsQueue } = board
  const { squares } = board.state.position.clone()
  return positionAnimationsQueue.enqueue(async () => {
    board.state.orientation = side
    view.redrawBoard()
    view.redrawPieces(squares)
    if (isStill.matches) return
    for (const [name, value] of Object.entries({ half: `${view.squareWidth / 2}px`, shift: `${view.pieceXTranslate}px`, size: view.scalingY })) {
      element.style.setProperty(`--${name}`, value)
    }
    element.classList.add('spinning')
    const spin = element.animate([{ '--spin': '-180deg' }, { '--spin': '0deg' }], { duration: SPIN_MS, easing: 'ease-in-out' })
    await spin.finished.catch(() => {})
    element.classList.remove('spinning')
  })
}
