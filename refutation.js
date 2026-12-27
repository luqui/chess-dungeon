import { boardAt, centipawns, winPercent } from './book.js'

// Holding the refutation this long proves the point even if the board stays messy.
export const RECOVERY_MOVES = 6
// One good move could be luck, or the only sensible one.
const MIN_RECOVERY_MOVES = 2

// The trainee takes the other side and refutes their own mistake, the last move of
// `line`, which brought them from `best` to `cp`.
//
// play() and reply() alternate. They resolve to
// - 'good'
// - 'slip', for a move that lets the mistake off. It is not played, so another may be tried.
//   The `lesson` compares it with a better one.
// - 'refuted' or 'failed', which end it. Only checkmate is a failure.
// `evals` holds the eval after the mistake and after every move since, for the refuting side.
export class Refutation {
  constructor({ analyst, advantage, line, best, cp }) {
    const halfway = 100 - (winPercent(best) + winPercent(cp)) / 2
    const { san, uci } = line.history.at(-1)
    Object.assign(this, {
      analyst, line, best, cp, san, uci, at: line.length - 1, held: 0, done: false, lesson: null, evals: [-cp],
      // The refuting side must keep at least half of what the mistake gave it.
      hold: Math.min(advantage, centipawns(halfway)),
    })
  }

  async play(uci) {
    const { analyst, line, hold } = this
    const fails = ({ cp, best }) => cp < hold && best >= hold
    let verdict = await analyst.judge(line.key, uci)
    if (fails(verdict)) verdict = await analyst.confirm(line.key, uci)
    if (fails(verdict)) {
      this.lesson = line.miss(uci, verdict)
      return 'slip'
    }
    line.play(uci)
    this.held++
    this.evals.push(verdict.cp)
    return line.isOver ? this.#finish('refuted') : 'good'
  }

  async reply() {
    const { analyst, line } = this
    line.play((await analyst.lines(line.key))[0].uci)
    if (boardAt(line.key).isCheckmate()) return this.#finish('failed')
    this.evals.push(await analyst.best(line.key))
    return line.isOver || await this.#isProven() ? this.#finish('refuted') : 'good'
  }

  async #isProven() {
    const { analyst, line, hold, held } = this
    if (held >= RECOVERY_MOVES) return true
    if (held < MIN_RECOVERY_MOVES) return false
    // No move keeps the edge, although the trainee has made no error.
    if (await analyst.best(line.key) < hold) return true
    return analyst.isStable(line.key, hold)
  }

  #finish(result) {
    this.done = true
    return result
  }
}
