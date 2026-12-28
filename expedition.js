import { START, applyUci, boardAt, other, turnOf, winPercent } from './book.js'
import { MATE_CP } from './engine.js'
import { givesAway } from './judgement.js'
import { Line } from './line.js'
import { Refutation } from './refutation.js'

// The chance that players at the level of the dungeon go wrong, from which ground is unstable.
const RISKY = 0.05

// One trip into a dungeon, from the town at the opening position until the trainee is
// back there, or dead.
//
// - Ground is stable when players at the level of the dungeon would rarely give
//   away `advantage` there.
//   The trainee is then `free` to go back. Elsewhere they must play on.
// - Reaching stable ground clears it and every room on the way there. A cleared room
//   is safe from then on.
// - On the way back the opponent may choose other replies. One that leads to unstable
//   ground that is not cleared is an ambush.
// - A move that gives away `advantage` is a mistake, unless it is in the book or was graded as good. It
//   costs a heart, and the trainee must refute it (`recovery`) to take it back. Each slip in
//   the refutation costs another heart, and is taken back at once.
//   They get hints for moves that players rated `helper` would miss.
// - The trainee dies when no hearts are left, or when the game is lost on the board.
// - A stable advantage opens a portal to town.
// - The trainee earns elos by good moves, on any ground. `earned` tells the `merit` of the last
//   move and the `count` of new elos. `reclaimed` tells how many were picked up from a lost trip.
//
// - `onAppraise` hears when the dungeon knows what the moves from where they stand deserve.
//
// `outcome` is null, or what the dungeon made of the trip, with a `result` of 'home'
// or 'died'. `lesson` compares a move that ended something with a better one.
// `onEnter` hears of new moves, by the history and where they start in it.
export class Expedition {
  constructor({
    analyst, dungeon, opponent, color, advantage, helper, random = Math.random, onMove = () => {}, onEnter = () => {}, onAppraise = () => {},
  }) {
    Object.assign(this, { analyst, dungeon, opponent, color, advantage, helper, random, onEnter, onAppraise })
    const { line, mistake } = dungeon.journey ?? { line: [] }
    this.line = new Line({ moves: line })
    Object.assign(this, { footing: null, recovery: null, refuted: null, lesson: null, outcome: null, earned: null, reclaimed: 0 })
    if (mistake) this.#err(mistake)
    this.line.onMove = onMove
  }

  get history() { return this.line.history }
  get soundHistory() { return this.recovery ? this.history.slice(0, this.recovery.at) : this.history }
  get record() { return this.line.record }
  get key() { return this.line.key }
  get hearts() { return this.outcome?.result === 'died' ? 0 : this.dungeon.quest.hearts }
  get side() { return this.recovery ? other(this.color) : this.color }
  get paused() { return !this.outcome && !!this.recovery?.done }
  get myTurn() { return this.#isTurnOf(this.side) }
  get theirTurn() { return this.#isTurnOf(other(this.side)) }
  get free() {
    return !this.outcome && !this.recovery && this.line.length > 0 && !!this.footing &&
      (this.footing.stable || this.dungeon.isCleared(this.key))
  }

  #isTurnOf(color) {
    return !this.outcome && !this.paused && turnOf(this.key) === color && (!!this.recovery || !this.line.isOver)
  }

  // Plays the trainee's move. Resolves to
  // - 'good' or 'over'
  // - 'mistake', which starts a recovery
  // - 'slip', a move in a recovery that fails and is not played
  // - 'refuted', which ends one, though the board stays until goBack().
  async play(uci) {
    this.earned = null
    if (this.recovery) return this.#afterRefuting(await this.recovery.play(uci))
    const { analyst, line } = this
    let verdict = await analyst.judge(this.key, uci)
    if (this.#isMistake(verdict)) verdict = await analyst.confirm(this.key, uci)
    const { best, cp } = verdict
    this.refuted = null
    if (this.#isMistake(verdict) && !await this.#isGood(uci)) {
      if (!this.dungeon.quest.hurt()) return this.#die(line.miss(uci, verdict))
      this.#save({ uci, best, cp })
      this.#err({ uci, best, cp })
      if (boardAt(this.key).isGameOver()) return this.#die()
      await this.recovery.look()
      return 'mistake'
    }
    this.dungeon.absolve(this.key, uci)
    this.earned = await this.#reward(uci)
    this.footing = null
    line.play(uci)
    if (line.isOver) await this.arrive()
    this.#save()
    return 'good'
  }

  // Plays the opponent's move and takes stock. Same results as play().
  async reply() {
    if (this.recovery) return this.#afterRefuting(await this.recovery.reply())
    return this.#meet(await this.opponent(this.history, this.random), Math.max(0, this.line.length - 1))
  }

  // Goes one move back. Resolves to 'back', 'ambush', or 'over' in town.
  async back() {
    if (!this.free) throw new Error('there is no way back from here')
    const { line } = this
    this.refuted = null
    if (turnOf(this.key) !== this.color) line.rewind(line.length - 1)
    else {
      const before = this.history.slice(0, -1)
      const uci = await this.opponent(before, this.random)
      if (uci !== this.history.at(-1).uci && await this.#isDangerous([...before.map(h => h.uci), uci], applyUci(before.at(-1)?.key ?? START, uci).key)) {
        line.rewind(before.length)
        const result = await this.#meet(uci, before.length)
        return result === 'over' ? result : 'ambush'
      }
      line.rewind(Math.max(0, line.length - 2))
    }
    if (!line.length) return this.#goHome('walk')
    await this.arrive()
    return 'back'
  }

  async takePortal() {
    if (!this.free || !this.footing.portal) throw new Error('there is no portal here')
    return this.#goHome('portal')
  }

  // Leaves a finished refutation for the position where the mistake was made.
  async goBack() {
    const { at, uci, san } = this.recovery
    this.line.rewind(at)
    Object.assign(this, { refuted: { uci, san }, recovery: null })
    await this.arrive()
  }

  // Takes stock of where the trainee stands.
  async arrive() {
    this.reclaimed = 0
    if (this.recovery) return this.recovery.look()
    if (!this.line.length || (this.theirTurn && !this.line.isOver)) return
    this.footing = await this.#survey(this.history.map(h => h.uci), this.key, this.line.isOver)
    const { stable, portal } = this.footing
    this.reclaimed = stable ? this.dungeon.clear(this.history, portal) : this.dungeon.reach(this.history)
    this.#save()
    // A failure shows once a move is played.
    if (this.myTurn && this.dungeon.pays(this.history)) this.#appraise().catch(() => {})
  }

  async #appraise() {
    const { key } = this
    await this.#grade()
    if (this.key === key && !this.recovery && !this.outcome) this.onAppraise()
  }

  // Has the moves from here graded, unless they were.
  async #grade() {
    const { key, dungeon, history } = this
    if (!dungeon.merits(key)) dungeon.appraise(key, await this.analyst.merits(history.map(h => h.uci), dungeon.quest.level.rating))
  }

  async #isGood(uci) {
    if (!this.dungeon.pays(this.history)) return false
    await this.#grade()
    return !!this.dungeon.merits(this.key)[uci]
  }

  async #reward(uci) {
    if (!this.dungeon.pays(this.history)) return null
    await this.#grade()
    return this.dungeon.earn(this.history, uci)
  }

  async #survey(line, key, isOver) {
    if (isOver) return { stable: true, portal: boardAt(key).isCheckmate(), cp: boardAt(key).isCheckmate() ? MATE_CP : 0 }
    const { analyst, advantage } = this
    const best = await analyst.best(key)
    const { rating } = this.dungeon.quest.level
    const stable = await analyst.slips(line, cp => !givesAway(winPercent(best), cp, advantage), rating) < RISKY
    return { stable, cp: best, portal: stable && best >= advantage && await analyst.isStable(key, advantage) }
  }

  async #isDangerous(line, key) {
    return !this.dungeon.isCleared(key) && !(await this.#survey(line, key, false)).stable
  }

  async #meet(uci, start) {
    this.footing = null
    this.line.play(uci)
    this.dungeon.enter(this.history)
    this.onEnter(this.history, start)
    if (boardAt(this.key).isCheckmate()) return this.#die()
    await this.arrive()
    return 'good'
  }

  async #afterRefuting(result) {
    if (result === 'failed') return this.#die()
    if (result === 'slip' && !this.dungeon.quest.hurt()) return this.#die(this.recovery.lesson)
    if (result === 'refuted') {
      const { from, uci } = this.history[this.recovery.at]
      this.dungeon.refute(from, uci)
      this.#save()
    }
    return result
  }

  async #goHome(via) {
    this.outcome = { result: 'home', via, cp: this.footing?.cp, ...this.dungeon.quest.goHome() }
    return 'over'
  }

  async #die(lesson = null) {
    this.lesson = lesson
    this.outcome = { result: 'died', ...await this.dungeon.die(this.soundHistory) }
    return 'over'
  }

  #isMistake({ best, cp, isTheory }) { return !isTheory && givesAway(winPercent(best), cp, this.advantage) }

  // Plays a mistake, and has the trainee refute it.
  #err({ uci, best, cp }) {
    const { analyst, advantage, helper, line } = this
    line.play(uci)
    this.recovery = new Refutation({ analyst, advantage, helper, line, best, cp })
  }

  // Keeps the place, and any mistake there that is still to be refuted.
  #save(mistake) { this.dungeon.saveJourney({ line: this.soundHistory.map(h => h.uci), mistake }) }
}
