import test from 'node:test'
import assert from 'node:assert/strict'
import { RATE, soundOf } from '../sfx.js'
import { seeded } from './fixture.js'

// Stands for four recordings, each at a pitch of its own.
const coins = [300, 400, 500, 600].map(pitch =>
  Float32Array.from({ length: RATE / 2 }, (_, i) => 0.5 * Math.sin(2 * Math.PI * pitch * i / RATE) * Math.exp(-8 * i / RATE)))
const hit = pitch => Float32Array.from({ length: 0.3 * RATE }, (_, i) => 0.8 * Math.cos(2 * Math.PI * pitch * i / RATE) * Math.exp(-50 * i / RATE))
const recordings = { coins, portal: coins[0], pieces: [200, 250, 300, 350].map(hit), clacks: [900, 1000].map(hit) }
const loot = (count, random = seeded(7919)) => soundOf({ kind: 'loot', count }, recordings, random)
const peakOf = sound => sound.reduce((most, x) => Math.max(most, Math.abs(x)), 0)
const crossings = sound => sound.reduce((sum, x, i) => sum + (i > 0 && x * sound[i - 1] < 0 ? 1 : 0), 0)
// How long it takes until nothing louder than a thirtieth of the peak is left.
const lengthOf = sound => {
  const quiet = peakOf(sound) / 30
  return sound.findLastIndex(x => Math.abs(x) > quiet) / RATE
}

test('every sound is loud enough, does not clip, and ends in silence', () => {
  const cues = [{ kind: 'move' }, { kind: 'capture' }, { kind: 'check' }, { kind: 'mistake' }, { kind: 'ambush' }, { kind: 'death' }, { kind: 'portal' }, ...[1, 2, 5, 6, 40, 500, 5000].map(count => ({ kind: 'loot', count }))]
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

test('moves are short and softer than the events of the game, and check rings on', () => {
  const [move, capture, check, mistake] = ['move', 'capture', 'check', 'mistake'].map(kind => soundOf({ kind }, recordings))
  assert.ok(lengthOf(move) < 0.25 && lengthOf(capture) < 0.35, `${lengthOf(move)}, ${lengthOf(capture)}`)
  assert.ok(lengthOf(check) > 2 * lengthOf(move) && lengthOf(check) < 1.5, `${lengthOf(check)}`)
  for (const sound of [move, capture, check]) assert.ok(peakOf(sound) < peakOf(mistake))
  for (const kind of ['move', 'capture', 'check']) {
    assert.equal(new Set([0, 1, 2, 3].map(take => soundOf({ kind, take }, recordings).join())).size, 4, `each ${kind} has its takes`)
  }
  // They are heard as soon as the piece moves.
  for (const sound of [move, capture, check]) assert.ok(sound.findIndex(x => Math.abs(x) > peakOf(sound) / 2) < 0.02 * RATE)
})
