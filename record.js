// The tree of everything played in one game. The main line runs through the
// current move, and lines that were taken back stay on as variations.
export class GameRecord {
  #path = [{ children: [] }]

  get ply() { return this.#path.length - 1 }

  play(san) { this.#path.push(childOf(this.#path.at(-1), san)) }
  rewind(ply) { this.#path.length = ply + 1 }

  // Adds an alternative to the move after `ply`, without playing it.
  suggest(ply, san) { childOf(this.#path[ply], san) }

  toPgn() { return line(this.#path[0], 0, new Set(this.#path), true).join(' ') }
}

function childOf(node, san) {
  const existing = node.children.find(c => c.san === san)
  if (!existing) node.children.push({ san, children: [] })
  return existing ?? node.children.at(-1)
}

function line(node, ply, main, numbered) {
  const words = []
  const move = ({ san }) => {
    if (ply % 2 === 0) words.push(`${ply / 2 + 1}.`)
    else if (numbered) words.push(`${(ply + 1) / 2}...`)
    words.push(san)
  }
  while (node.children.length) {
    const next = node.children.find(c => main.has(c)) ?? node.children[0]
    const others = node.children.filter(c => c !== next)
    move(next)
    for (const other of others) {
      words.push(`(${line({ children: [other] }, ply, main, true).join(' ')})`)
    }
    numbered = others.length > 0
    node = next
    ply++
  }
  return words
}

// A Lichess analysis board for a game, seen from `color`, at the position after `ply` moves.
export const analysisUrl = (pgn, color, ply) =>
  `https://lichess.org/analysis/pgn/${encodeURIComponent(pgn.replaceAll(' ', '_'))}` +
  `?color=${color === 'w' ? 'white' : 'black'}#${ply}`
