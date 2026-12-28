import test from 'node:test'
import assert from 'node:assert/strict'
import { MOST } from '../combo.js'
import { RATE, soundOf } from '../sfx.js'
import { seeded } from './fixture.js'

// Stands for four recordings, each at a pitch of its own.
const coins = [300, 400, 500, 600].map(pitch =>
  Float32Array.from({ length: RATE / 2 }, (_, i) => 0.5 * Math.sin(2 * Math.PI * pitch * i / RATE) * Math.exp(-8 * i / RATE)))
const hit = pitch => Float32Array.from({ length: 0.3 * RATE }, (_, i) => 0.8 * Math.cos(2 * Math.PI * pitch * i / RATE) * Math.exp(-50 * i / RATE))
const recordings = { coins, portal: coins[0], move: hit(250), capture: hit(300), swords: hit(1500), ambush: hit(100), level: coins[0] }
const MULTIPLIERS = Array.from({ length: MOST - 1 }, (_, i) => i + 2)
const loot = (count, random = seeded(7919)) => soundOf({ kind: 'loot', count }, recordings, random)
const peakOf = sound => sound.reduce((most, x) => Math.max(most, Math.abs(x)), 0)
const crossings = sound => sound.reduce((sum, x, i) => sum + (i > 0 && x * sound[i - 1] < 0 ? 1 : 0), 0)
// How long it takes until nothing louder than a thirtieth of the peak is left.
// The pitch of a single note, from the shift by which it is most like itself.
const pitchOf = sound => {
  const size = Math.floor(sound.length / 2)
  const likeness = lag => { let sum = 0; for (let i = 0; i < size; i++) sum += sound[i] * sound[i + lag]; return sum }
  const lags = Array.from({ length: Math.floor(RATE / 200 - RATE / 1000) }, (_, i) => i + Math.ceil(RATE / 1000))
  return RATE / lags.reduce((a, b) => (likeness(b) > likeness(a) ? b : a))
}
const lengthOf = sound => {
  const quiet = peakOf(sound) / 30
  return sound.findLastIndex(x => Math.abs(x) > quiet) / RATE
}

test('every sound is loud enough, does not clip, and ends in silence', () => {
  const cues = [{ kind: 'move' }, { kind: 'capture' }, { kind: 'check' }, { kind: 'mistake' }, { kind: 'ambush' }, { kind: 'death' }, { kind: 'portal' }, { kind: 'level' }, ...[1, 2, 5, 6, 40, 500, 5000].map(count => ({ kind: 'loot', count })), ...MULTIPLIERS.map(count => ({ kind: 'multiplier', count }))]
  for (const cue of cues) {
    const sound = soundOf(cue, recordings, seeded(7919))
    const name = JSON.stringify(cue)
    assert.ok(sound.every(Number.isFinite), name)
    assert.ok(peakOf(sound) > 0.3 && peakOf(sound) <= 0.95, `${name}: ${peakOf(sound)}`)
    assert.ok(Math.abs(sound.at(-1)) < 1e-3, name)
    assert.ok(lengthOf(sound) < 6, `${name}: ${lengthOf(sound)}`)
  }
})

test('one loot is a small coin, a few are a larger one, and more go on for longer', () => {
  const random = seeded(104729)
  const pitches = count => new Set(Array.from({ length: 40 }, () => Math.round(crossings(loot(count, random)) / 50) * 50))
  assert.deepEqual([...pitches(1)].sort(), [300, 400])
  for (const count of [2, 5]) assert.deepEqual([...pitches(count)].sort(), [500, 600])
  const lengths = [6, 12, 35, 100].map(count => lengthOf(loot(count)))
  lengths.slice(1).forEach((length, i) => assert.ok(length > lengths[i] + 0.2, lengths.join()))
})

test('each multiplier sounds higher than the one before, softly, and after the coin has struck', () => {
  const rises = MULTIPLIERS.map(count => soundOf({ kind: 'multiplier', count }, recordings))
  const pitches = rises.map(rise => pitchOf(rise.slice(0.145 * RATE, 0.21 * RATE)))
  pitches.slice(1).forEach((pitch, i) => assert.ok(pitch > pitches[i], pitches.join()))
  for (const rise of rises) {
    assert.ok(rise.slice(0, 0.1 * RATE).every(x => x === 0))
    assert.ok(lengthOf(rise) < 2, `${lengthOf(rise)}`)
    assert.ok(peakOf(rise) < peakOf(loot(1)))
  }
})

test('moves are short, and softer than a mistake', () => {
  const [move, capture, check, mistake] = ['move', 'capture', 'check', 'mistake'].map(kind => soundOf({ kind }, recordings))
  assert.ok(lengthOf(move) < 0.25 && lengthOf(capture) < 0.35, `${lengthOf(move)}, ${lengthOf(capture)}`)
  for (const sound of [move, capture, check]) assert.ok(peakOf(sound) < peakOf(mistake))
  // They are heard as soon as the piece moves.
  for (const sound of [move, capture, check]) assert.ok(sound.findIndex(x => Math.abs(x) > peakOf(sound) / 2) < 0.02 * RATE)
})
