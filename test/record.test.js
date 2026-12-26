import test from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from '../vendor/chess.js/chess.js'
import { GameRecord, analysisUrl } from '../record.js'

test('the record keeps lines that were taken back as variations', () => {
  const record = new GameRecord()
  for (const san of ['e4', 'f6', 'Nf3', 'g5']) record.play(san)
  record.rewind(1)
  for (const san of ['e5', 'Nf3', 'Nc6']) record.play(san)
  record.suggest(2, 'f4')
  record.suggest(2, 'Nf3')
  assert.equal(record.ply, 4)
  const pgn = record.toPgn()
  assert.equal(pgn, '1. e4 e5 (1... f6 2. Nf3 g5) 2. Nf3 (2. f4) 2... Nc6')
  const chess = new Chess()
  chess.loadPgn(pgn)
  assert.deepEqual(chess.history(), ['e4', 'e5', 'Nf3', 'Nc6'])
})

test('the analysis link survives checks and variations', () => {
  const url = new URL(analysisUrl('1. e4 f6 2. Qh5+ (2. d4)', 'b', 3))
  assert.equal(decodeURIComponent(url.pathname), '/analysis/pgn/1._e4_f6_2._Qh5+_(2._d4)')
  assert.deepEqual([url.search, url.hash], ['?color=black', '#3'])
})
