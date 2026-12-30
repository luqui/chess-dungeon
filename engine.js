export const MATE_CP = 10000

// A UCI engine as a function from a position to graded moves. The owner connects
// it to a process or worker: `send` takes commands, and output goes to `receive`.
export class Engine {
  #jobs = []
  #running = null
  #isStopping = false
  #failure = null

  constructor(send) { this.send = send }

  // { uci: cp } for the best `lines` moves (among `only`, if given), for the side to move.
  // Searches that are `isIdle` only run while there are no others, and start over if one comes.
  grade(key, { lines, nodes, only = [], isIdle = false }) {
    return new Promise((resolve, reject) => {
      if (this.#failure) return reject(this.#failure)
      const commands = [
        'ucinewgame',
        `setoption name MultiPV value ${lines}`,
        `position fen ${key} 0 1`,
        `go nodes ${nodes}` + (only.length ? ` searchmoves ${only.join(' ')}` : ''),
      ]
      this.#jobs.push({ commands, resolve, reject, isIdle })
      if (!this.#running) this.#start()
      else if (this.#running.isIdle && !isIdle && !this.#isStopping) {
        this.#isStopping = true
        this.send('stop')
      }
    })
  }

  receive(line) {
    const job = this.#running
    if (!job) return
    if (!line.startsWith('bestmove')) return job.ranking.read(line)
    if (!this.#isStopping) {
      this.#jobs.splice(this.#jobs.indexOf(job), 1)
      job.resolve(job.ranking.latest)
    }
    this.#start()
  }

  fail(error) {
    this.#failure = error
    this.#jobs.splice(0).forEach(job => job.reject(error))
  }

  #start() {
    this.#isStopping = false
    this.#running = this.#jobs.find(job => !job.isIdle) ?? this.#jobs[0] ?? null
    if (!this.#running) return
    this.#running.ranking = new Ranking()
    this.#running.commands.forEach(c => this.send(c))
  }
}

// The latest ranking the engine reported in full with exact scores. Moves change
// rank between reports, so lines from different reports cannot be mixed.
export class Ranking {
  latest = {}
  #report = []

  read(line) {
    const m = /multipv (\d+) score (cp|mate) (-?\d+)( \w+bound)?.* pv (\S+)/.exec(line)
    if (!m) return
    const [, rank, unit, score, bound, uci] = m
    if (rank === '1') this.#report = []
    const cp = unit === 'cp' ? Number(score) : Number(score) > 0 ? MATE_CP : -MATE_CP
    this.#report.push({ uci, cp, exact: !bound })
    if (this.#report.length >= Object.keys(this.latest).length && this.#report.every(l => l.exact)) {
      this.latest = Object.fromEntries(this.#report.map(l => [l.uci, l.cp]))
    }
  }
}
