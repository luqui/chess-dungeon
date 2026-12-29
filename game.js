import { applyUci, boardAt, other, positionAfter, turnOf, winPercent } from './book.js'
import { givesAway } from './judgement.js'
import { Line } from './line.js'
import { Refutation, isPunishable } from './refutation.js'

// The smallest gain in expected score (percent) that counts as an improvement.
const IMPROVEMENT = 1

// One training game against `opponent`, a function from the history to a move. The
// trainee plays `color`, and errs by giving away `advantage`
// centipawns' worth since the high point of the game. Book moves are never errors, and
// each sets the high point anew.
// - One move that loses it all is a mistake. The trainee takes the other side and
//   must refute it (`recovery`) to take it back, with hints for moves that players rated
//   `helper` would miss. When `forgiving`, a mistake that most of those players would not punish
//   is played like any other move, and later ones are measured from there.
// - Several moves are a slide. The trainee steps back through them (`review`) and
//   must improve one, to continue from there.
//
// `refuted` is the mistake just taken back, until another move replaces it.
//
// `outcome` is null, or { result: 'won' | 'lost' | 'drawn', cp, lesson }, cp from
// the trainee's current side. A loss may have a lesson, { played, better }, about
// the position then on the board. `record` keeps every line played. The caller
// alternates play() with reply().
export class Game {
  #high = { percent: 0, cp: null, at: 0 }

  constructor({ analyst, opponent, color, advantage, helper, forgiving = false, random = Math.random, onMove = () => {} }) {
    Object.assign(this, { analyst, opponent, color, advantage, helper, forgiving, random })
    this.onMove = onMove
    this.line = new Line({ onMove: () => this.onMove() })
    this.recovery = null
    this.review = null
    this.outcome = null
    this.refuted = null
  }

  // The moves up to the position on the board.
  get history() { return this.review ? this.line.history.slice(0, this.reviewed.at) : this.line.history }
  get record() { return this.line.record }
  get key() { return positionAfter(this.history) }
  get side() { return this.recovery ? other(this.color) : this.color }
  // Whether a finished refutation waits for goBack().
  get paused() { return !this.outcome && !!this.recovery?.done }
  get lesson() { return this.outcome?.lesson ?? null }
  get theirTurn() { return this.#goesOn && turnOf(this.key) !== this.side }
  get myTurn() { return this.#goesOn && turnOf(this.key) === this.side }
  get #goesOn() { return !this.outcome && !this.paused && !this.recovery?.isSunk }

  // The move being reconsidered.
  get reviewed() { return this.review.moves[this.review.cursor] }

  // The move that went wrong, while it is being put right or once it has lost.
  get error() { return this.line.history[this.#errorAt] ?? null }
  // The game up to its error, if it has one.
  get soundHistory() { return this.error ? this.line.history.slice(0, this.#errorAt) : this.history }

  get #errorAt() {
    if (this.recovery) return this.recovery.at
    if (this.review) return this.reviewed.at
    if (this.outcome?.result !== 'lost') return -1
    return this.line.history.length - (turnOf(this.key) === this.color ? 2 : 1)
  }

  // Whether there is a move to reconsider, earlier or later.
  mayStep(direction) {
    if (this.outcome || !this.review) return !this.outcome && !!this.recovery?.mayStep(direction)
    return !!this.review.moves[this.review.cursor + direction]
  }

  step(direction) {
    if (!this.mayStep(direction)) return
    if (this.review) this.review.cursor += direction
    else this.recovery.step(direction)
  }

  // Plays the trainee's move. Resolves to
  // - 'good' or 'over'
  // - 'mistake' or 'slide', which start a recovery or a review
  // - 'refuted', which ends a recovery, though the board stays until goBack()
  // - 'sunk', when the trainee must step() back in a recovery
  // - 'repaired', which ends a review
  // - 'same' for repeating the move under review, which changes nothing.
  async play(uci) {
    if (this.recovery) return this.#afterRefuting(await this.recovery.play(uci))
    if (this.review) return this.#improve(uci)
    const { key } = this
    let verdict = await this.analyst.judge(key, uci)
    if (this.#isError(verdict)) verdict = await this.analyst.confirm(key, uci)
    const { cp, best, isTheory } = verdict
    const isError = this.#isError(verdict)
    if (winPercent(best) > this.#high.percent) this.#setHigh(best, this.line.history.length)
    this.#advance(uci, { best, reached: winPercent(cp), isTheory })
    if (isTheory) this.#setHigh(cp, this.line.length + 1)
    if (isError && this.line.isOver) return this.#end('lost', cp)
    return (isError && await this.#punish(cp)) || this.#settle(cp, 'good')
  }

  // Plays the opponent's move and takes stock. Same results as play(). A reply that
  // exposes an error is never played, because finding it is the trainee's task.
  async reply() {
    if (this.recovery) return this.#afterRefuting(await this.recovery.reply())
    const uci = await this.opponent(this.line.history, this.random)
    const { key } = applyUci(this.key, uci)
    const board = boardAt(key)
    const cp = await this.analyst.best(key)
    const mine = this.line.history.at(-1)
    if (mine) mine.reached = Math.min(mine.reached, winPercent(cp))
    const isExposed = mine && !mine.isTheory && givesAway(this.#high.percent, cp, this.advantage)
    const punishment = isExposed && await this.#punish(cp)
    if (punishment) return punishment
    const stable = cp >= this.advantage && await this.analyst.isStable(key, this.advantage)
    this.#advance(uci)
    if (board.isCheckmate()) return this.#end('lost', cp)
    if (this.line.isOver) return this.#end('drawn', 0)
    return stable ? this.#end('won', cp) : 'good'
  }

  #isError({ cp, best, isTheory }) {
    return !isTheory && givesAway(Math.max(this.#high.percent, winPercent(best)), cp, this.advantage)
  }

  #setHigh(cp, at) { this.#high = { percent: winPercent(cp), cp, at } }

  // The trainee's last move brought the eval down to `cp`. Resolves to 'mistake', 'slide', or null if it is forgiven.
  async #punish(cp) {
    const last = this.line.history.at(-1)
    last.reached = winPercent(cp)
    const alone = this.#high.at === this.line.history.length - 1 || givesAway(winPercent(last.best), cp, this.advantage)
    const moves = this.line.history
      .map(({ uci, san, best, reached }, at) => ({ at, uci, san, loss: winPercent(best) - reached }))
      .filter(({ at }) => at >= this.#high.at && (at - this.#high.at) % 2 === 0)
      .slice(alone ? -1 : 0)
    const review = { moves, cursor: moves.length - 1, cp, highCp: this.#high.cp }
    if (!alone) {
      this.review = review
      return 'slide'
    }
    const { analyst, advantage, helper, line } = this
    const mistake = { analyst, advantage, helper, best: last.best, cp }
    if (this.forgiving && !await isPunishable({ ...mistake, moves: line.history.map(h => h.uci) })) {
      this.#setHigh(cp, line.length + 1)
      return null
    }
    this.recovery = new Refutation({ ...mistake, line })
    await this.recovery.look()
    return 'mistake'
  }

  #afterRefuting(result) {
    const { lesson } = this.recovery
    if (result === 'slip') return this.#end('lost', lesson.played.cp, lesson)
    return result === 'failed' ? this.#end('lost', -Infinity) : result
  }

  // Leaves a finished refutation for the position where the mistake was made.
  goBack() {
    const { at } = this.recovery
    const { uci, san } = this.line.history[at]
    this.line.rewind(at)
    this.refuted = { uci, san }
    this.recovery = null
  }

  async #improve(uci) {
    const { key, reviewed, review } = this
    if (uci === reviewed.uci) return 'same'
    const moves = await this.analyst.compare(key, [reviewed.uci, uci])
    const [before, after] = [reviewed.uci, uci].map(u => moves.find(m => m.uci === u).cp)
    if (winPercent(after) - winPercent(before) < IMPROVEMENT) {
      this.record.suggest(reviewed.at, applyUci(key, uci).san)
      return this.#concede(review)
    }
    this.line.rewind(reviewed.at)
    this.review = null
    this.#advance(uci, { best: after, reached: winPercent(after) })
    this.#setHigh(after, this.line.history.length - 1)
    return this.#settle(after, 'repaired')
  }

  // The line on the board may go on past the move under review.
  #lesson(played, better) {
    const line = new Line({ moves: this.history.map(h => h.uci) })
    const lesson = line.lesson(played, better)
    this.record.suggest(line.length, lesson.better.san)
    return lesson
  }

  // Loses by the loosest move under review.
  async #concede(review) {
    const cursor = review.moves.reduce((worst, m, i, all) => (m.loss > all[worst].loss ? i : worst), 0)
    this.review = { ...review, cursor }
    const { uci } = this.reviewed
    const better = (await this.analyst.lines(this.key)).find(m => m.uci !== uci)
    return this.#end('lost', review.cp, better && this.#lesson(uci, better.uci))
  }

  #settle(cp, result) {
    if (boardAt(this.key).isCheckmate()) return this.#end('won', cp)
    return this.line.isOver ? this.#end('drawn', 0) : result
  }

  // `best` is the eval before a trainee's move, and `reached` the expected score after it.
  #advance(uci, judged = {}) {
    this.refuted = null
    this.line.play(uci, judged)
  }

  #end(result, cp, lesson = null) {
    this.outcome = { result, cp, lesson }
    return 'over'
  }
}
