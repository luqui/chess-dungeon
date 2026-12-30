import { START, applyUci, boardAt, other, positionAfter, turnOf, winPercent } from './book.js'
import { randomFrom } from './chance.js'
import { MATE_CP } from './engine.js'
import { endangers, givesAway } from './judgement.js'
import { Line } from './line.js'
import { Refutation, isPunishable } from './refutation.js'

// The chance that players of the trainee's strength go wrong, from which ground is unstable.
const RISKY = 0.05

const idOf = history => history.map(h => h.uci).join(' ')

// One trip into a dungeon, from the town at the opening position until the trainee is
// back there, or dead.
//
// - Ground is stable when players of the trainee's strength would rarely fall
//   behind by `advantage` there. To miss a chance is not to fall behind.
//   The trainee is then `free` to go back. Elsewhere they must play on.
// - Unstable ground that is not cleared is danger. The trainee `isInDanger` until they are known to stand elsewhere.
// - A cleared room is safe from then on. Stable ground is cleared by reaching it. A hall where the opponent
//   is to move is cleared by getting up out of it. Unstable ground is cleared once the trainee has a move there to a cleared hall.
// - The trainee may also walk by one move at a time, up or down. While they are `isWalking`, the
//   opponent waits. Whenever they walk out of a hall of the opponent, even a cleared one, that one picks a reply.
//   It is an ambush if it is not the one that the trainee walks by, and leads to unstable ground that is not cleared.
// - A move that gives away `advantage` is a mistake, unless it is in the book or was graded as good. It
//   costs a heart, and the trainee must refute it (`recovery`) to take it back. Each slip in
//   the refutation costs another heart, and is taken back at once. So does losing the edge by weak moves, which the trainee takes back.
//   They get hints for moves that players rated `ahead` of the trainee's strength would miss.
// - When `forgiving`, a mistake that most of those players would not punish is played like any other move.
// - A mistake also lowers the multiplier of what moves earn. `hasDropped` tells whether the last move did.
// - The trainee dies when no hearts are left, or when the game is lost on the board.
// - A stable advantage opens a portal to town.
// - The trainee earns elos by good moves, on any ground. `earned` tells the `merit` of the last
//   move, whether it `isBest`, and the `count` of new elos,
//   which is so many `times` over what it merits. `reclaimed` tells how many were picked up from a lost trip.
//
// - `onAppraise` hears when the dungeon knows what the moves from where they stand deserve.
//
// `stands` is the eval that the trainee's own last move left them with. It does not tell that the opponent blundered since,
// unless a portal does.
// `ambushes` counts those that the trainee was caught in and survived.
// `outcome` is null, or what the dungeon made of the trip, with a `result` of 'home'
// or 'died'. `lesson` compares a move that ended something with a better one.
// `onEnter` hears of new moves, by the history and where they start in it.
export class Expedition {
  #wasInDanger = false
  // What decides the opponent's next answers, by the lines before them.
  #luck = new Map()

  constructor({
    analyst, dungeon, opponent, color, advantage, ahead = 0, forgiving = false, random = Math.random, onMove = () => {}, onEnter = () => {}, onAppraise = () => {},
  }) {
    Object.assign(this, { analyst, dungeon, opponent, color, advantage, ahead, forgiving, random, onEnter, onAppraise })
    const { journey } = dungeon
    const { line, mistake } = journey ?? { line: [] }
    this.line = new Line({ moves: line })
    Object.assign(this, { footing: null, recovery: null, refuted: null, lesson: null, outcome: null, earned: null, hasDropped: false, reclaimed: 0, ambushes: 0, stands: 0 })
    this.isWalking = !!journey && !mistake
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
    if (this.outcome || this.recovery) return false
    if (!this.line.length) return this.myTurn || this.isWalking
    return this.theirTurn || (!!this.footing && (this.footing.stable || this.dungeon.isCleared(this.key)))
  }

  // How many times they have to climb to get to town. A first hall of the opponent is one to stop in.
  get hallsToTown() { return turnOf(START) === this.color ? Math.max(1, this.line.length) : this.line.length + 1 }

  get isInDanger() { return this.#wasInDanger && !this.outcome && !this.recovery }

  #isTurnOf(color) {
    return !this.outcome && !this.paused && !this.recovery?.isSunk && turnOf(this.key) === color && (!!this.recovery || !this.line.isOver)
  }

  // Plays the trainee's move. Resolves to
  // - 'good' or 'over'
  // - 'mistake', which starts a recovery
  // - 'slip', a move in a recovery that fails and is not played
  // - 'refuted', which ends one, though the board stays until goBack().
  // - 'sunk', when the trainee must step() back in one
  async play(uci) {
    Object.assign(this, { earned: null, hasDropped: false, reclaimed: 0, isWalking: false })
    if (this.recovery) return this.#afterRefuting(await this.recovery.play(uci))
    const { analyst, line } = this
    let verdict = await analyst.judge(this.key, uci)
    if (this.#isMistake(verdict)) verdict = await analyst.confirm(this.key, uci)
    const { best, cp } = verdict
    this.refuted = null
    if (this.#isMistake(verdict) && !await this.#isGood(uci) && !await this.#isForgiven(uci, verdict)) {
      this.hasDropped = this.dungeon.quest.stumble()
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

  // Goes on by a move of either side, without an answer. Same results as play(), or 'ambush'.
  async walk(uci) {
    if (this.theirTurn) return await this.#ambush(uci) ?? this.#meet(uci)
    const result = await this.play(uci)
    this.isWalking = !this.recovery
    return result
  }

  // Plays the opponent's move and takes stock. Same results as play().
  async reply() {
    this.isWalking = false
    if (this.recovery) return this.#afterRefuting(await this.recovery.reply())
    return this.#meet(await this.#answer())
  }

  // Goes one move back. Resolves to 'back', 'ambush', or 'over' in town.
  async back() {
    if (!this.free) throw new Error('there is no way back from here')
    const { line, dungeon } = this
    Object.assign(this, { refuted: null, isWalking: true })
    const ambush = await this.#leaveHall()
    if (ambush) return ambush
    const isLast = this.hallsToTown === 1
    if (turnOf(this.key) !== this.color) dungeon.clear(this.history.slice(0, -1))
    line.rewind(Math.max(0, line.length - 1))
    this.footing = null
    if (isLast) return this.#goHome('walk')
    this.#save()
    await this.arrive()
    return 'back'
  }

  // Finds out all that the trainee will meet if they climb to town from here, from the nearest place on, so that they need not wait then.
  async foresee() {
    if (!this.free) return
    const { key, history, analyst: { idle } } = this
    for (let plies = history.length; plies >= 0; plies--) {
      const way = history.slice(0, plies)
      const isHere = plies === history.length
      const isHall = turnOf(positionAfter(way)) !== this.color
      const steps = [
        () => this.#leftWith(way, idle),
        async () => isHall && !(isHere && this.line.isOver) && this.#isDangerous(way, await this.#pick(way), idle),
        () => !isHall && !isHere && plies && this.#survey(way.map(h => h.uci), positionAfter(way), false, idle),
      ]
      for (const step of steps) {
        if (this.key !== key || this.outcome) return
        await step()
      }
    }
  }

  // What the opponent would answer to a line now. Their luck there holds until they do.
  #pick(history) {
    const id = idOf(history)
    if (!this.#luck.has(id)) this.#luck.set(id, String(this.random()))
    return this.opponent(history, randomFrom(this.#luck.get(id)))
  }

  #answer() {
    const picked = this.#pick(this.history)
    this.#luck.delete(idOf(this.history))
    return picked
  }

  // Lets the opponent stop someone who leaves by the move `uci`, or upwards. Resolves to 'ambush', 'over' or null.
  async #ambush(uci = null) {
    const reply = await this.#answer()
    if (reply === uci || !await this.#isDangerous(this.history, reply)) return null
    if (await this.#meet(reply) === 'over') return 'over'
    this.ambushes++
    return 'ambush'
  }

  // Clears a hall of the opponent by getting up out of it, unless they ambush the trainee. Resolves as #ambush() does.
  async #leaveHall() {
    if (!this.theirTurn) return null
    const ambush = await this.#ambush()
    if (!ambush) this.dungeon.clear(this.history)
    return ambush
  }

  async takePortal() {
    if (!this.free || !this.footing?.portal) throw new Error('there is no portal here')
    return this.#goHome('portal')
  }

  // Goes back or forward through the moves of a refutation.
  mayStep(direction) { return !this.outcome && !!this.recovery?.mayStep(direction) }
  step(direction) { if (this.mayStep(direction)) this.recovery.step(direction) }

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
    this.stands = await this.#leftWith(this.history)
    if (!this.line.length || (this.theirTurn && !this.line.isOver)) return
    this.footing = await this.#survey(this.history.map(h => h.uci), this.key, this.line.isOver)
    const { stable, portal, cp } = this.footing
    this.#wasInDanger = !stable && !this.dungeon.isCleared(this.key)
    if (portal || this.line.isOver) this.stands = cp
    this.reclaimed = stable ? this.dungeon.clear(this.history, portal) : this.dungeon.reach(this.history)
    this.#save()
    // A failure shows once a move is played.
    if (this.myTurn && this.dungeon.pays(this.history)) this.#appraise().catch(() => {})
  }

  // The eval after the trainee's own last move in a line.
  async #leftWith(history, analyst = this.analyst) {
    const moved = history.findLast(({ from }) => turnOf(from) === this.color)
    return moved ? 0 - await analyst.best(moved.key) : 0
  }

  async #appraise() {
    const { key } = this
    await this.#grade()
    if (this.key === key && !this.recovery && !this.outcome) this.onAppraise()
  }

  // Has the moves from here graded, unless they were.
  async #grade() {
    const { key, dungeon, history } = this
    const { strength } = dungeon.quest
    if (!dungeon.isGraded(key)) dungeon.appraise(key, await this.analyst.grades(history.map(h => h.uci), strength, this.advantage), strength)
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

  async #survey(line, key, isOver, analyst = this.analyst) {
    if (isOver) return { stable: true, portal: boardAt(key).isCheckmate(), cp: boardAt(key).isCheckmate() ? MATE_CP : 0 }
    const { advantage } = this
    const stable = await this.#isStable(line, analyst)
    const best = await analyst.best(key)
    return { stable, cp: best, portal: stable && best >= advantage && await analyst.isStable(key, advantage) }
  }

  async #isStable(line, analyst) {
    return await analyst.slips(line, (cp, best) => !endangers(best, cp, this.advantage), this.dungeon.quest.strength) < RISKY
  }

  async #isDangerous(history, reply, analyst = this.analyst) {
    const { key } = applyUci(positionAfter(history), reply)
    if (boardAt(key).isGameOver()) return boardAt(key).isCheckmate()
    return !this.dungeon.isCleared(key) && !await this.#isStable([...history.map(h => h.uci), reply], analyst)
  }

  async #meet(uci) {
    const start = Math.max(0, this.line.length - 1)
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
    if (['slip', 'sunk'].includes(result) && !this.dungeon.quest.hurt()) return this.#die(result === 'slip' ? this.recovery.lesson : this.recovery.blame())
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
    this.outcome = { result: 'died', ...this.dungeon.die(this.soundHistory) }
    return 'over'
  }

  #isMistake({ best, cp, isTheory }) { return !isTheory && givesAway(winPercent(best), cp, this.advantage) }

  // What players would have to be rated to punish mistakes without help.
  get #helper() { return this.dungeon.quest.strength + this.ahead }

  async #isForgiven(uci, { best, cp }) {
    const { analyst, advantage, history } = this
    const moves = [...history.map(h => h.uci), uci]
    return this.forgiving && !await isPunishable({ analyst, advantage, helper: this.#helper, moves, best, cp })
  }

  // Plays a mistake, and has the trainee refute it.
  #err({ uci, best, cp }) {
    const { analyst, advantage, line } = this
    this.footing = null
    line.play(uci)
    this.recovery = new Refutation({ analyst, advantage, helper: this.#helper, line, best, cp })
  }

  // Keeps the place, and any mistake there that is still to be refuted.
  #save(mistake) { this.dungeon.saveJourney({ line: this.soundHistory.map(h => h.uci), mistake }) }
}
