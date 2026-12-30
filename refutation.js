import { applyUci, boardAt, centipawns, materialLead, turnOf, winPercent } from './book.js'
import { isAsGood } from './judgement.js'

// Holding the refutation this long proves the point even if the board stays messy.
export const RECOVERY_MOVES = 6
// One good move could be luck, or the only sensible one.
const MIN_RECOVERY_MOVES = 2
// Winning this many pawns' worth of pieces shows what was wrong with the mistake.
const DECISIVE_GAIN = 2

// What the refuting side must keep: at least half of what the mistake gave it, or `advantage`.
const holdAfter = ({ best, cp, advantage }) => Math.min(advantage, centipawns(100 - (winPercent(best) + winPercent(cp)) / 2))

// Whether most players rated `helper` would find a move that holds after a mistake, the last of `moves`.
// If not, its refutation starts with a hint.
export const isPunishable = async ({ analyst, advantage, helper, moves, best, cp }) =>
  !await analyst.hint(moves, holdAfter({ best, cp, advantage }), helper)

// The trainee takes the other side and refutes their own mistake, the last move of
// `line`, which brought them from `best` to `cp`.
//
// look() comes first. Then play() and reply() alternate. They resolve to
// - 'good'
// - 'slip', for a move that lets the mistake off, though a better one was there. It is not played, so another may be tried.
//   The `lesson` compares it with a better one.
// - 'sunk', for a reply after which no move holds, though better ones before would have kept the edge. The
//   trainee must step() back then, as long as it `isSunk`.
// - 'refuted' or 'failed', which end it. Only checkmate is a failure. A refutation ends with the trainee's move that proves it, whatever
//   the best answer is. That one is not played then.
// `hint` is a move that holds, where most players rated `helper` would miss all of those.
// `evals` holds the eval after the mistake and after every move since, for the refuting side.
//
// Before a move, the trainee may step() back and forward through the moves that they tried last. Another move
// replaces those from there on. What is known depends only on the line on the board.
export class Refutation {
  // What was tried after the mistake, and is known of it, also beyond the line on the board.
  #tried = []
  #evals = []
  #hints = []
  // The move that gave away the most when the edge last sank.
  #weakest = null

  constructor({ analyst, advantage, helper, line, best, cp }) {
    const { san, uci } = line.history.at(-1)
    Object.assign(this, {
      analyst, helper, line, best, cp, san, uci, at: line.length - 1, done: false, lesson: null,
      hold: holdAfter({ best, cp, advantage }),
    })
    this.#evals.push(-cp)
  }

  // How many moves were made since the mistake.
  get #since() { return this.line.length - this.at - 1 }
  // How many of them are the trainee's.
  get held() { return Math.ceil(this.#since / 2) }
  get evals() { return this.#evals.slice(0, this.#since + 1) }
  get hint() { return this.#hints[this.held] ?? null }
  get isSunk() { return !this.done && this.#since % 2 === 0 && this.evals.at(-1) < this.hold }

  mayStep(direction) {
    return !this.done && this.#since % 2 === 0 && (direction < 0 ? this.held > 0 : this.#since < this.#tried.length)
  }

  // Goes one move and its reply back or forward, if there are any.
  step(direction) {
    if (!this.mayStep(direction)) return
    if (direction < 0) this.line.rewind(this.line.length - 2)
    else this.line.replay(this.#tried.slice(this.#since, this.#since + 2))
  }

  // Goes back to the move that did the most to sink the edge. Returns the lesson of it.
  blame() {
    const { at, uci, verdict } = this.#weakest
    this.line.rewind(at)
    return this.line.miss(uci, verdict)
  }

  // Sees whether the trainee needs a hint for the move they are to make.
  async look() {
    const { analyst, line, hold, helper } = this
    this.#hints[this.held] = await analyst.hint(line.history.map(h => h.uci), hold, helper)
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
    this.#hints.length = this.held + 1
    this.#evals.length = this.#since + 1
    this.#tried.length = this.#since
    this.#tried.push(uci)
    this.#evals.push(verdict.cp)
    line.play(uci)
    return line.isOver || await this.#outlook(await this.#answer()) === 'refuted' ? this.#finish('refuted') : 'good'
  }

  async reply() {
    const { line } = this
    const answer = await this.#answer()
    const outlook = await this.#outlook(answer)
    this.#evals.push(answer.cp)
    this.#tried.push(answer.uci)
    line.play(answer.uci)
    if (outlook === 'sunk') return 'sunk'
    if (outlook !== 'good') return this.#finish(outlook)
    if (line.isOver) return this.#finish('refuted')
    await this.look()
    return 'good'
  }

  // The best answer to the trainee's last move, as { uci, key, cp }, with the eval after it.
  async #answer() {
    const { analyst, line } = this
    const [{ uci }] = await analyst.lines(line.key)
    const { key } = applyUci(line.key, uci)
    return { uci, key, cp: await analyst.best(key) }
  }

  // What the trainee's moves come to if they are answered like that: 'good', 'sunk', 'refuted' or 'failed'.
  async #outlook({ key, cp }) {
    const { analyst, hold, held } = this
    if (boardAt(key).isCheckmate()) return 'failed'
    if (cp < hold) return await this.#wasKeepable(cp) ? 'sunk' : 'refuted'
    if (held >= RECOVERY_MOVES) return 'refuted'
    const isProven = held >= MIN_RECOVERY_MOVES && (this.#gainAt(key) >= DECISIVE_GAIN || await analyst.isStable(key, hold))
    return isProven ? 'refuted' : 'good'
  }

  // What the refuting side, whose turn it is at a place, has won there since before the mistake, in pawns.
  #gainAt(key) {
    const side = turnOf(key)
    return materialLead(key, side) - materialLead(this.line.history[this.at].from, side)
  }

  // Whether the trainee has given away as much as is missing at an eval.
  async #wasKeepable(cp) {
    const { line, analyst, hold } = this
    const wasted = []
    for (let at = this.at + 1; at < line.length; at += 2) {
      const { from, uci } = line.history[at]
      const verdict = await analyst.confirm(from, uci)
      wasted.push({ at, uci, verdict, loss: winPercent(verdict.best) - winPercent(verdict.cp) })
    }
    this.#weakest = wasted.reduce((a, b) => (b.loss > a.loss ? b : a))
    return winPercent(cp) + wasted.reduce((sum, { loss }) => sum + loss, 0) >= winPercent(hold)
  }

  #finish(result) {
    this.done = true
    return result
  }
}
