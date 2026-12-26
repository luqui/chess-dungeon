import { START, applyUci, boardAt, centipawns, other, turnOf, winPercent } from './book.js'
import { GameRecord } from './record.js'

// Holding the refutation this long proves the point even if the board stays messy.
export const RECOVERY_MOVES = 6
// One good move could be luck, or the only sensible one.
const MIN_RECOVERY_MOVES = 2
// The smallest gain in expected score (percent) that counts as an improvement.
const IMPROVEMENT = 1

// The expected score (percent) that `advantage` centipawns is worth from level.
const worth = advantage => winPercent(advantage) - 50

// Whether standing at `cp` has given away the significant amount since a high point
// of `high` percent. Whoever still has a significant advantage has given nothing away.
export const givesAway = (high, cp, advantage) =>
  cp < advantage && high - winPercent(cp) >= worth(advantage) - 1e-9

export const goodOptions = (book, key, advantage) => {
  const best = winPercent(book.best(key))
  return book.theory(key).filter(m => !givesAway(best, m.cp, advantage))
}

// One training game against `opponent`, a function from the history to a move. The
// trainee plays `color`, and errs by giving away `advantage`
// centipawns' worth since the high point of the game.
// - One move that loses it all is a mistake. The trainee takes the other side and
//   must refute it (`recovery`) to take it back.
// - Several moves are a slide. The trainee steps back through them (`review`) and
//   must improve one, to continue from there.
//
// Starting either one burns the torch, which `relight` sound moves light again.
// `dark` is how many are still needed. An error in the dark loses at once.
//
// The game starts after the moves of `line`. `refuted` is a move that already
// failed in this position, until another move replaces it.
//
// `outcome` is null, or { result: 'won' | 'lost' | 'drawn', cp, lesson }, cp from
// the trainee's current side. A loss may have a lesson, { played, better }, about
// the position then on the board. `record` keeps every line played. The caller
// alternates play() with reply().
export class Game {
  #history = []
  #high = { percent: 0, cp: null, at: 0 }

  constructor({
    analyst, opponent, color, advantage, relight = 0, line = [], refuted = null, random = Math.random, onMove = () => {},
  }) {
    Object.assign(this, { analyst, opponent, color, advantage, relight, random, onMove: () => {} })
    this.record = new GameRecord()
    this.recovery = null
    this.review = null
    this.outcome = null
    this.dark = 0
    for (const uci of line) this.#advance(uci)
    this.refuted = refuted
    this.onMove = onMove
  }

  // The moves up to the position on the board.
  get history() { return this.review ? this.#history.slice(0, this.reviewed.at) : this.#history }
  get key() { return this.history.at(-1)?.key ?? START }
  get side() { return this.recovery ? other(this.color) : this.color }
  // Whether a finished refutation waits for goBack().
  get paused() { return !this.outcome && !!this.recovery?.done }
  get myTurn() { return !this.outcome && !this.paused && turnOf(this.key) === this.side }

  // The move being reconsidered.
  get reviewed() { return this.review.moves[this.review.cursor] }

  // The move that went wrong, while it is being put right or once it has lost.
  get error() { return this.#history[this.#errorAt] ?? null }
  // The game up to its error, if it has one.
  get soundHistory() { return this.error ? this.#history.slice(0, this.#errorAt) : this.history }

  get #errorAt() {
    if (this.recovery) return this.recovery.at
    if (this.review) return this.reviewed.at
    if (this.outcome?.result !== 'lost') return -1
    return this.#history.length - (turnOf(this.key) === this.color ? 2 : 1)
  }

  step(direction) {
    const { moves, cursor } = this.review
    this.review.cursor = Math.min(Math.max(cursor + direction, 0), moves.length - 1)
  }

  // Plays the trainee's move. Resolves to
  // - 'good' or 'over'
  // - 'mistake' or 'slide', which start a recovery or a review
  // - 'refuted', which ends a recovery, though the board stays until goBack()
  // - 'repaired', which ends a review
  // - 'same' for repeating the move under review, which changes nothing.
  async play(uci) {
    if (this.recovery) return this.#refute(uci)
    if (this.review) return this.#improve(uci)
    const { key } = this
    let verdict = await this.analyst.judge(key, uci)
    if (this.#isError(verdict)) verdict = await this.analyst.confirm(key, uci)
    const { cp, best } = verdict
    const isError = this.#isError(verdict)
    if (winPercent(best) > this.#high.percent) this.#setHigh(best, this.#history.length)
    this.#advance(uci, { best, reached: winPercent(cp) })
    if (isError) return this.#isTerminal() ? this.#end('lost', cp) : this.#punish(cp)
    return this.#settle(cp, 'good')
  }

  // Plays the opponent's move and takes stock. Same results as play(). A reply that
  // exposes an error is never played, because finding it is the trainee's task.
  async reply() {
    if (this.recovery) {
      this.#advance((await this.analyst.lines(this.key))[0].uci)
      if (boardAt(this.key).isCheckmate()) return this.#end('lost', -Infinity)
      return this.#isTerminal() || await this.#isRefuted() ? this.#completeRefutation() : 'good'
    }
    const uci = await this.opponent(this.#history, this.random)
    const { key } = applyUci(this.key, uci)
    const board = boardAt(key)
    const cp = await this.analyst.best(key)
    const mine = this.#history.at(-1)
    if (mine) mine.reached = Math.min(mine.reached, winPercent(cp))
    if (mine && givesAway(this.#high.percent, cp, this.advantage)) return this.#punish(cp)
    const stable = cp >= this.advantage && await this.analyst.isStable(key, this.advantage)
    this.#advance(uci)
    if (this.dark) this.dark--
    if (board.isCheckmate()) return this.#end('lost', cp)
    if (this.#isTerminal()) return this.#end('drawn', 0)
    return stable ? this.#end('won', cp) : 'good'
  }

  #isError({ cp, best }) {
    return givesAway(Math.max(this.#high.percent, winPercent(best)), cp, this.advantage)
  }

  #setHigh(cp, at) { this.#high = { percent: winPercent(cp), cp, at } }

  // The trainee's last move brought the eval down to `cp`.
  #punish(cp) {
    const last = this.#history.at(-1)
    last.reached = winPercent(cp)
    const alone = this.#high.at === this.#history.length - 1 || givesAway(winPercent(last.best), cp, this.advantage)
    const moves = this.#history
      .map(({ uci, san, best, reached }, at) => ({ at, uci, san, loss: winPercent(best) - reached }))
      .filter(({ at }) => at >= this.#high.at && (at - this.#high.at) % 2 === 0)
      .slice(alone ? -1 : 0)
    const review = { moves, cursor: moves.length - 1, cp, highCp: this.#high.cp }
    if (this.dark) return this.#concede({ ...review, inTheDark: true })
    this.dark = this.relight
    if (!alone) {
      this.review = review
      return 'slide'
    }
    const kept = centipawns(100 - winPercent(cp) - worth(this.advantage) / 2)
    this.recovery = {
      san: last.san, cp, best: last.best, held: 0, at: this.#history.length - 1,
      // The refuting side must keep at least half of what the mistake gave it.
      hold: Math.min(this.advantage, kept),
    }
    return 'mistake'
  }

  async #refute(uci) {
    const { key, recovery } = this
    const fails = ({ cp, best }) => cp < recovery.hold && best >= recovery.hold
    let verdict = await this.analyst.judge(key, uci)
    if (fails(verdict)) verdict = await this.analyst.confirm(key, uci)
    if (fails(verdict)) return this.#teach(verdict.cp, uci, verdict.bestUci)
    this.#advance(uci)
    recovery.held++
    return this.#isTerminal() ? this.#completeRefutation() : 'good'
  }

  async #isRefuted() {
    const { hold, held } = this.recovery
    if (held >= RECOVERY_MOVES) return true
    if (held < MIN_RECOVERY_MOVES) return false
    const cp = await this.analyst.best(this.key)
    // No move keeps the edge, although the trainee has made no error.
    if (cp < hold) return true
    return this.analyst.isStable(this.key, hold)
  }

  #completeRefutation() {
    this.recovery.done = true
    return 'refuted'
  }

  // Leaves a finished refutation for the position where the mistake was made.
  goBack() {
    const { at } = this.recovery
    const { uci, san } = this.#history[at]
    this.#rewind(at)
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
    this.#rewind(reviewed.at)
    this.review = null
    this.#advance(uci, { best: after, reached: winPercent(after) })
    this.#setHigh(after, this.#history.length - 1)
    return this.#settle(after, 'repaired')
  }

  // Loses by the loosest move under review.
  async #concede(review) {
    const cursor = review.moves.reduce((worst, m, i, all) => (m.loss > all[worst].loss ? i : worst), 0)
    this.review = { ...review, cursor }
    const { uci } = this.reviewed
    const better = (await this.analyst.lines(this.key)).find(m => m.uci !== uci)
    return better ? this.#teach(review.cp, uci, better.uci) : this.#end('lost', review.cp)
  }

  #settle(cp, result) {
    if (boardAt(this.key).isCheckmate()) return this.#end('won', cp)
    return this.#isTerminal() ? this.#end('drawn', 0) : result
  }

  // `best` is the eval before a trainee's move, and `reached` the expected score after it.
  #advance(uci, judged = {}) {
    this.#history.push({ from: this.key, uci, ...applyUci(this.key, uci), ...judged })
    this.record.play(this.#history.at(-1).san)
    this.refuted = null
    this.onMove()
  }

  #rewind(at) {
    this.#history.length = at
    this.record.rewind(at)
  }

  // Loses by a move from the position on the board, where another was better.
  #teach(cp, played, better) {
    const [bad, good] = [played, better].map(uci => ({ uci, san: applyUci(this.key, uci).san }))
    if (this.recovery) this.record.play(bad.san)
    this.record.suggest(this.history.length, good.san)
    return this.#end('lost', cp, { played: bad, better: good })
  }

  #isTerminal() {
    return boardAt(this.key).isGameOver() || this.#history.filter(h => h.key === this.key).length >= 3
  }

  #end(result, cp, lesson = null) {
    this.outcome = { result, cp, lesson }
    return 'over'
  }
}
