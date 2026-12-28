import { boardAt, centipawns, winPercent } from './book.js'
import { isAsGood } from './judgement.js'

// Holding the refutation this long proves the point even if the board stays messy.
export const RECOVERY_MOVES = 6
// One good move could be luck, or the only sensible one.
const MIN_RECOVERY_MOVES = 2

// The trainee takes the other side and refutes their own mistake, the last move of
// `line`, which brought them from `best` to `cp`.
//
// look() comes first. Then play() and reply() alternate. They resolve to
// - 'good'
// - 'slip', for a move that lets the mistake off, though a better one was there. It is not played, so another may be tried.
//   The `lesson` compares it with a better one.
// - 'refuted' or 'failed', which end it. Only checkmate is a failure.
// `hint` is a move that holds, where most players rated `helper` would miss all of those.
// `evals` holds the eval after the mistake and after every move since, for the refuting side.
export class Refutation {
  constructor({ analyst, advantage, helper, line, best, cp }) {
    const halfway = 100 - (winPercent(best) + winPercent(cp)) / 2
    const { san, uci } = line.history.at(-1)
    Object.assign(this, {
      analyst, helper, line, best, cp, san, uci, hint: null, at: line.length - 1, held: 0, done: false, lesson: null, evals: [-cp],
      // The refuting side must keep at least half of what the mistake gave it.
      hold: Math.min(advantage, centipawns(halfway)),
    })
  }

  // Sees whether the trainee needs a hint for the move they are to make.
  async look() {
    const { analyst, line, hold, helper } = this
    this.hint = await analyst.hint(line.history.map(h => h.uci), hold, helper)
  }

  async play(uci) {
    const { analyst, line, hold } = this
    const fails = ({ cp, best }) => cp < hold && (best >= hold || !isAsGood(cp, best))
    let verdict = await analyst.judge(line.key, uci)
    if (fails(verdict)) verdict = await analyst.confirm(line.key, uci)
    if (fails(verdict)) {
      this.lesson = line.miss(uci, verdict)
      return 'slip'
    }
    this.hint = null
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
    if (line.isOver || await this.#isProven()) return this.#finish('refuted')
    await this.look()
    return 'good'
  }

  async #isProven() {
    const { analyst, line, hold, held } = this
    if (held >= RECOVERY_MOVES) return true
    // No move keeps the edge, although the trainee has made no error.
    if (await analyst.best(line.key) < hold) return true
    return held >= MIN_RECOVERY_MOVES && analyst.isStable(line.key, hold)
  }

  #finish(result) {
    this.done = true
    return result
  }
}
