import { Chess } from './vendor/chess.js/chess.js'
import * as ort from './vendor/onnxruntime/ort.wasm.min.mjs'
import { inTurn } from './inturn.js'

ort.env.wasm.numThreads = 1

// The runtime asks for as much as 4 GB of address space, which iPhones may refuse.
const MOST_PAGES = 4096
const { Memory } = WebAssembly
WebAssembly.Memory = function (limits) { return new Memory({ ...limits, maximum: Math.min(limits.maximum, MOST_PAGES) }) }

const HISTORY = 8
const SQUARES = 64
const PIECES = 'pnbrqk'
const PLANES = 2 * PIECES.length
const PROMOTIONS = 'qrbn'

// Squares count from the side to move, so that the network always plays up the board.
const squareFor = (color, file, rank) => (color === 'w' ? rank : 7 - rank) * 8 + file

// The last eight positions, each as the side to move there sees it. The first one stands in for
// those before it.
function encode(moves) {
  const chess = new Chess()
  const seen = [{ board: chess.board(), us: chess.turn() }]
  for (const uci of moves) {
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
    seen.push({ board: chess.board(), us: chess.turn() })
  }
  const tokens = new Float32Array(SQUARES * HISTORY * PLANES)
  for (let age = 0; age < HISTORY; age++) {
    const { board, us } = seen[Math.max(0, seen.length - 1 - age)]
    const first = (HISTORY - 1 - age) * PLANES
    board.forEach((row, fromTop) => row.forEach((piece, file) => {
      if (!piece) return
      const plane = first + PIECES.indexOf(piece.type) + (piece.color === us ? 0 : PIECES.length)
      tokens[squareFor(us, file, 7 - fromTop) * HISTORY * PLANES + plane] = 1
    }))
  }
  return { tokens, chess }
}

// Where the network's output holds a move: by its squares, and then promotions by their files.
function outputIndex({ from, to, promotion, color }) {
  const [origin, target] = [from, to].map(name => squareFor(color, name.charCodeAt(0) - 97, name[1] - 1))
  if (!promotion) return origin * SQUARES + target
  return SQUARES * SQUARES + ((origin % 8) * 8 + (target % 8)) * PROMOTIONS.length + PROMOTIONS.indexOf(promotion)
}

function softmax(scores) {
  const highest = Math.max(...scores)
  const weights = scores.map(score => Math.exp(score - highest))
  const total = weights.reduce((sum, w) => sum + w, 0)
  return weights.map(w => w / total)
}

// Maia predicts human play: a network file becomes a function from a rating in Lichess blitz and
// the moves of a game so far to { uci: probability } for the next one, between players so rated.
// The `runtime` is the WebAssembly of ONNX Runtime, which else gets it itself.
export async function loadMaia(file, runtime = null) {
  if (runtime) ort.env.wasm.wasmBinary = runtime
  const session = await ort.InferenceSession.create(new Uint8Array(file))
  const infer = inTurn(inputs => session.run(inputs))
  return async (rating, moves) => {
    const { tokens, chess } = encode(moves)
    const elo = new ort.Tensor('float32', Float32Array.of(rating), [1])
    const { policy } = await infer({
      tokens: new ort.Tensor('float32', tokens, [1, SQUARES, HISTORY * PLANES]), own: elo, other: elo,
    })
    const legal = chess.moves({ verbose: true })
    const chances = softmax(legal.map(move => policy.data[outputIndex(move)]))
    return Object.fromEntries(legal.map(({ lan }, i) => [lan, chances[i]]))
  }
}
