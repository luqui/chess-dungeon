// The licence of the game, and where its source is.
export const LICENSE = 'AGPL-3.0-only'
export const SOURCE = 'https://github.com/luqui/chess-dungeon'

const freesound = (name, title, by, id) => ({ title, by, license: 'CC0-1.0', source: `https://freesound.org/s/${id}/`, files: [`sfx/${name}.mp3`] })

// All that others made, or that a model did. Each names its `files`, or folders of them, and the `text` of a
// licence that has to go along with them.
export const CREDITS = [
  { title: 'Stockfish.js 19', by: 'the Stockfish developers and Chess.com', license: 'GPL-3.0-only', source: 'https://github.com/nmrugg/stockfish.js', files: ['vendor/stockfish/'], text: 'vendor/stockfish/Copying.txt' },
  { title: 'Maia-3 5M, exported in 8 bits by build/maia.py', by: 'CSSLab, University of Toronto', license: 'AGPL-3.0-only', source: 'https://github.com/CSSLab/maia3', files: ['vendor/maia/'], text: 'vendor/maia/LICENSE' },
  { title: 'ONNX Runtime', by: 'Microsoft', license: 'MIT', source: 'https://github.com/microsoft/onnxruntime', files: ['vendor/onnxruntime/'], text: 'vendor/onnxruntime/LICENSE' },
  { title: 'chess.js', by: 'Jeff Hlywa', license: 'BSD-2-Clause', source: 'https://github.com/jhlywa/chess.js', files: ['vendor/chess.js/'], text: 'vendor/chess.js/LICENSE' },
  { title: 'cm-chessboard', by: 'Stefan Haack', license: 'MIT', source: 'https://github.com/shaack/cm-chessboard', files: ['vendor/cm-chessboard/'], text: 'vendor/cm-chessboard/LICENSE' },
  { title: 'Chess pieces', by: 'Colin M.L. Burnett', license: 'GPL-2.0-or-later', source: 'https://github.com/lichess-org/lila/tree/master/public/piece/cburnett', files: ['vendor/cburnett/'], text: 'vendor/stockfish/Copying.txt' },
  { title: 'Grenze Gotisch', by: 'the Grenze Gotisch Project Authors', license: 'OFL-1.1', source: 'https://github.com/Omnibus-Type/Grenze-Gotisch', files: ['fonts/'], text: 'fonts/OFL.txt' },
  { title: 'Games', by: 'Lichess', license: 'CC0-1.0', source: 'https://database.lichess.org', files: ['book.json'] },
  { title: 'Names of openings', by: 'Lichess', license: 'CC0-1.0', source: 'https://github.com/lichess-org/chess-openings', files: ['build/eco/'] },
  { title: 'Pictures of levels and loot', by: 'Seedream 5.5', license: LICENSE, files: ['levels/', 'loot/'] },
  { title: 'Pictures of walls, floors and doors', by: 'Gemini Nano Banana 3', license: LICENSE, files: ['stone/'] },
  freesound('coin-1', 'Dropping Single Coin On Floor 5', 'keatonmarek', 533777),
  freesound('coin-2', 'Coin Clink Free', 'AardsReal', 842172),
  freesound('coin-3', 'coins - in cloth 09', 'Anthousai', 336580),
  freesound('coin-4', '54-Caen_monedas', 'UsuarioLeal', 446519),
  freesound('portal', 'Heal Restore', 'Qvantor', 878621),
  freesound('move', 'Chess Pieces', 'MattyCauldron', 765866),
  freesound('capture', 'Chess Pieces Drop', 'IENBA', 755250),
  freesound('capture', 'Chess Pieces Move (Close)', 'JJTaynos', 733927),
  freesound('swords', 'Sword Clash', 'Bird_man', 275159),
  freesound('ambush', 'Gates of Hell 2 (Gate Slam 2)', 'magnuswaker', 530061),
  freesound('level', 'French horn and Timpani Fanfare short', 'marlocarlo', 803823),
]
