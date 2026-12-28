import { Chess } from './vendor/chess.js/chess.js'
import { keyOf } from './book.js'
import { parseNet } from './lc0net.js'

export const RATINGS = [1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800, 1900]

// Each rating has a network of its own, with errors of its own. Averaging the predictions for a
// rating and its neighbours evens them out.
export const smoothed = predict => async (rating, line) => {
  const at = RATINGS.indexOf(rating)
  const near = await Promise.all(RATINGS.slice(Math.max(0, at - 1), at + 2).map(r => predict(r, line)))
  return Object.fromEntries(Object.keys(near[0]).map(uci => [uci, near.reduce((sum, chances) => sum + chances[uci], 0) / near.length]))
}

const HISTORY = 8
const BOARD_PLANES = 13
const PLANES = HISTORY * BOARD_PLANES + 8
const PIECES = 'pnbrqk'

const DIRECTIONS = [[0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1]]
const KNIGHT_JUMPS = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]]
const SLIDES = 7 * DIRECTIONS.length
const PROMOTIONS = SLIDES + KNIGHT_JUMPS.length

// Ranks count from the side to move, so that the network always plays up the board.
const rankFor = (color, rank) => (color === 'w' ? rank : 7 - rank)

// The board as the network sees it: the last eight positions, then the state of play.
function encode(moves) {
  const chess = new Chess()
  const boards = [chess.board()]
  const keys = [keyOf(chess)]
  for (const uci of moves) {
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
    boards.push(chess.board())
    keys.push(keyOf(chess))
  }
  const us = chess.turn()
  const them = us === 'w' ? 'b' : 'w'
  const planes = new Float32Array(PLANES * 64)
  const fill = (plane, value) => planes.fill(value, plane * 64, (plane + 1) * 64)

  for (let age = 0; age < Math.min(HISTORY, boards.length); age++) {
    const base = age * BOARD_PLANES
    const now = boards.length - 1 - age
    boards[now].forEach((row, fromTop) => row.forEach((piece, file) => {
      if (!piece) return
      const plane = base + PIECES.indexOf(piece.type) + (piece.color === us ? 0 : PIECES.length)
      planes[plane * 64 + rankFor(us, 7 - fromTop) * 8 + file] = 1
    }))
    if (keys.indexOf(keys[now]) < now) fill(base + 2 * PIECES.length, 1)
  }
  const state = HISTORY * BOARD_PLANES
  const [ours, theirs] = [us, them].map(color => chess.getCastlingRights(color))
  ;[ours.q, ours.k, theirs.q, theirs.k, us === 'b'].forEach((on, i) => fill(state + i, on ? 1 : 0))
  fill(state + 5, Number(chess.fen().split(' ')[4]))
  fill(state + 7, 1)
  return { planes, chess }
}

// Where the network's output holds a move. Castling counts as the king taking its rook.
function outputIndex({ from, to, piece, promotion, flags, color }) {
  const [file, rank] = [from.charCodeAt(0) - 97, rankFor(color, from[1] - 1)]
  const toFile = flags.includes('k') ? 7 : flags.includes('q') ? 0 : to.charCodeAt(0) - 97
  const [dx, dy] = [toFile - file, rankFor(color, to[1] - 1) - rank]
  let plane
  if (piece === 'n') {
    plane = SLIDES + KNIGHT_JUMPS.findIndex(([x, y]) => x === dx && y === dy)
  } else if (promotion && promotion !== 'n') {
    plane = PROMOTIONS + (dx + 1) * 3 + 'rbq'.indexOf(promotion)
  } else {
    const distance = Math.max(Math.abs(dx), Math.abs(dy))
    const direction = DIRECTIONS.findIndex(([x, y]) => x * distance === dx && y * distance === dy)
    plane = direction * 7 + distance - 1
  }
  return plane * 64 + rank * 8 + file
}

// Maia predicts human play: a network file becomes a function from the moves of a
// game so far to { uci: probability } for the next one.
export async function loadMaia(compressed) {
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'))
  const net = parseNet(new Uint8Array(await new Response(stream).arrayBuffer()))
  return moves => {
    const { planes, chess } = encode(moves)
    const output = net(planes)
    const legal = chess.moves({ verbose: true }).map(m => [m.lan, output[outputIndex(m)]])
    const highest = Math.max(...legal.map(([, score]) => score))
    const weights = legal.map(([uci, score]) => [uci, Math.exp(score - highest)])
    const total = weights.reduce((sum, [, w]) => sum + w, 0)
    return Object.fromEntries(weights.map(([uci, w]) => [uci, w / total]))
  }
}
