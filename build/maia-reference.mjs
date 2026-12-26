// Records lc0's move probabilities, which test/maia.test.js holds our evaluator to:
// node maia-reference.mjs WEIGHTS.pb.gz > ../test/maia-reference.json
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

const lines = {
  start: '',
  'black to move': 'e2e4',
  'castling both ways': 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 d2d3 g8f6 b1c3 d7d6 c1e3 c8e6 d1d2 d8d7',
  'black castles': 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 d2d3 g8f6 b1c3 d7d6 c1e3 c8e6 d1d2 d8d7 e1g1',
  'en passant': 'e2e4 a7a6 e4e5 d7d5',
  repetition: 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6',
  'white promotes': 'a2a4 b7b5 a4b5 a7a6 b5a6 c8b7 a6b7 h7h6',
  'black promotes': 'h2h3 g7g5 h3h4 g5h4 g2g3 h4g3 a2a3 g3g2 a3a4',
  'in check': 'e2e4 d7d5 f1b5',
  'long game': 'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3 e8g8 f1d3 d7d5 g1f3 c7c5 e1g1 b8c6 a2a3 b4c3 b2c3 d5c4 d3c4 d8c7 c4d3 e6e5 d1c2 f8e8 f3e5 c6e5 d4e5 c7e5',
}

const lc0 = spawn('lc0', [`--weights=${process.argv[2]}`, '--verbose-move-stats', '--minibatch-size=1',
  '--threads=1', '--policy-softmax-temp=1.0'], { stdio: ['pipe', 'pipe', 'ignore'] })
const output = createInterface({ input: lc0.stdout })[Symbol.asyncIterator]()
const reference = []
for (const [name, moves] of Object.entries(lines)) {
  lc0.stdin.write(`ucinewgame\nposition startpos${moves && ' moves ' + moves}\ngo nodes 1\n`)
  const policy = {}
  for (;;) {
    const { value: line, done } = await output.next()
    if (done) throw new Error('lc0 exited')
    if (line.startsWith('bestmove')) break
    const m = /info string (\w{4,5})\s.*\(P:\s*([\d.]+)%\)/.exec(line)
    if (m && m[1] !== 'node') policy[m[1]] = Number(m[2])
  }
  reference.push({ name, moves: moves.split(' ').filter(Boolean), policy })
}
lc0.kill()
console.log(JSON.stringify(reference, null, 1))
