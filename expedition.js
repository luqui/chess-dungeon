import { START, applyUci, boardAt, other, turnOf, winPercent } from './book.js'
import { givesAway } from './judgement.js'
import { Line } from './line.js'
import { Refutation } from './refutation.js'

export const FULL_HEALTH = 100
// Expected score (percent) that a move may give away for free.
const SLIP = 3
// The health that each percent of expected score is worth.
const HARM = 1.5

// The health that a move costs, which brings the trainee from `best` to `cp`.
export function harmOf(best, cp) {
  const loss = winPercent(best) - winPercent(cp)
  return loss < SLIP ? 0 : Math.round(HARM * loss)
}

// One trip into a dungeon, from the town at the opening position until the trainee is
// back there, or out of health.
//
// - Ground is stable when no ordinary move gives away `advantage`, nor does a pass.
//   The trainee is then `free` to go back. Elsewhere they must play on.
// - Reaching stable ground clears it and every room on the way there. A cleared room
//   is safe from then on.
// - On the way back the opponent may choose other replies. One that leads to unstable
//   ground that is not cleared is an ambush.
// - Moves cost health by what they give away. A mistake gives away `advantage`, and
//   the trainee refutes it (`recovery`) to heal half of the harm.
// - A stable advantage opens a portal to town.
//
// `outcome` is null, or what the dungeon made of the trip, with a `result` of 'home'
// or 'died'. `lesson` compares a move that ended something with a better one.
// `onEnter` hears of new moves, by the history and where they start in it.
export class Expedition {
  constructor({
    analyst, dungeon, opponent, color, advantage, random = Math.random, onMove = () => {}, onEnter = () => {},
  }) {
    Object.assign(this, { analyst, dungeon, opponent, color, advantage, random, onEnter })
    const { line, health } = dungeon.journey ?? { line: [], health: FULL_HEALTH }
    this.line = new Line({ moves: line, onMove })
    Object.assign(this, { health, harm: 0, footing: null, recovery: null, refuted: null, lesson: null, outcome: null })
  }

  get history() { return this.line.history }
  get soundHistory() { return this.recovery ? this.history.slice(0, this.recovery.at) : this.history }
  get record() { return this.line.record }
  get key() { return this.line.key }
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
  // - 'good', though it may have cost health, or 'over'
  // - 'mistake', which starts a recovery
  // - 'refuted' or 'failed', which end one, though the board stays until goBack().
  async play(uci) {
    if (this.recovery) return this.#afterRefuting(await this.recovery.play(uci))
    const { analyst, advantage, line } = this
    let verdict = await analyst.judge(this.key, uci)
    if (harmOf(verdict.best, verdict.cp)) verdict = await analyst.confirm(this.key, uci)
    const { best, cp, bestUci } = verdict
    this.refuted = null
    this.harm = harmOf(best, cp)
    this.health = Math.max(0, this.health - this.harm)
    if (givesAway(winPercent(best), cp, advantage)) {
      this.#save()
      line.play(uci)
      this.recovery = new Refutation({ analyst, advantage, line, best, cp })
      return 'mistake'
    }
    if (!this.health) return this.#die(bestUci && line.lesson(uci, bestUci))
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
      if (uci !== this.history.at(-1).uci && await this.#isDangerous(applyUci(before.at(-1)?.key ?? START, uci).key)) {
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
  goBack() {
    const { at, uci, san } = this.recovery
    this.line.rewind(at)
    Object.assign(this, { refuted: { uci, san }, recovery: null, lesson: null })
  }

  // Takes stock of the ground where the trainee stands.
  async arrive() {
    if (!this.line.length || (this.theirTurn && !this.line.isOver)) return
    this.footing = await this.#survey(this.key, this.line.isOver)
    if (this.footing.stable) this.dungeon.clear(this.history)
    this.#save()
  }

  async #survey(key, isOver) {
    if (isOver) return { stable: true, portal: boardAt(key).isCheckmate() }
    const { analyst, advantage } = this
    const best = await analyst.best(key)
    const stable = await analyst.survives(key, cp => !givesAway(winPercent(best), cp, advantage))
    return { stable, portal: stable && best >= advantage && await analyst.isStable(key, advantage) }
  }

  async #isDangerous(key) {
    return !this.dungeon.isCleared(key) && !(await this.#survey(key, false)).stable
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
    if (result === 'good') return result
    this.recovery.result = result
    if (result === 'refuted') this.health = Math.min(FULL_HEALTH, this.health + Math.round(this.harm / 2))
    else if (!this.health) return this.#die(this.recovery.lesson)
    this.lesson = this.recovery.lesson
    this.#save(this.recovery.at)
    return result
  }

  async #goHome(via) {
    this.health = FULL_HEALTH
    this.outcome = { result: 'home', via, ...await this.dungeon.goHome() }
    return 'over'
  }

  async #die(lesson = null) {
    Object.assign(this, { health: 0, lesson })
    this.outcome = { result: 'died', ...await this.dungeon.die(this.soundHistory) }
    return 'over'
  }

  #save(length = this.line.length) {
    this.dungeon.saveJourney({ line: this.history.slice(0, length).map(h => h.uci), health: Math.max(1, this.health) })
  }
}
