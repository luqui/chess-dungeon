import { applyUci, boardAt, positionAfter } from './book.js'
import { GameRecord } from './record.js'

// A line of moves on the board, { from, uci, san, key }, that can be taken back.
// `record` keeps everything that was ever played.
export class Line {
  constructor({ moves = [], onMove = () => {} } = {}) {
    this.history = []
    this.record = new GameRecord()
    for (const uci of moves) this.play(uci)
    this.onMove = onMove
  }

  get key() { return positionAfter(this.history) }
  get length() { return this.history.length }

  // Whether the game is over by the rules, or by repetition.
  get isOver() {
    return boardAt(this.key).isGameOver() || this.history.filter(h => h.key === this.key).length >= 3
  }

  // `notes` stay with the move in the history.
  play(uci, notes = {}) {
    this.#add(uci, notes)
    this.onMove?.()
  }

  // Plays moves again that were taken back, unheard, as rewind() is.
  replay(moves) { for (const uci of moves) this.#add(uci) }

  #add(uci, notes) {
    this.history.push({ from: this.key, uci, ...applyUci(this.key, uci), ...notes })
    this.record.play(this.history.at(-1).san)
  }

  rewind(length) {
    this.history.length = length
    this.record.rewind(length)
  }

  // Records a move that fails, without playing it. Returns the lesson of it, with evals.
  miss(uci, { cp, best, bestUci }) {
    this.record.play(applyUci(this.key, uci).san)
    const { played, better } = this.lesson(uci, bestUci)
    this.record.rewind(this.length)
    return { played: { ...played, cp }, better: { ...better, cp: best } }
  }

  // Compares a move from here with a better one, for the trainee to learn from.
  lesson(played, better) {
    const [bad, good] = [played, better].map(uci => ({ uci, san: applyUci(this.key, uci).san }))
    this.record.suggest(this.length, good.san)
    return { played: bad, better: good }
  }
}
