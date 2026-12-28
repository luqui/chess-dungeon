import { randomFrom } from './chance.js'

// Sounds, made from nothing. A sound is a list of samples, at `RATE` per second.
export const RATE = 44100

const TAU = 2 * Math.PI
const silence = seconds => new Float32Array(Math.ceil(seconds * RATE))
const make = (seconds, sample) => silence(seconds).map((_, i) => sample(i / RATE))
const note = semitones => 440 * 2 ** (semitones / 12)

// Plays sounds together, given as { sound, at, gain, speed }.
function mix(parts) {
  const whole = silence(Math.max(...parts.map(({ sound, at = 0, speed = 1 }) => at + sound.length / RATE / speed)))
  for (const { sound, at = 0, gain = 1, speed = 1 } of parts) {
    const start = Math.floor(at * RATE)
    const length = Math.min(whole.length - start, Math.floor((sound.length - 1) / speed))
    for (let i = 0; i < length; i++) {
      const j = Math.floor(i * speed)
      whole[start + i] += gain * (sound[j] + (i * speed - j) * (sound[j + 1] - sound[j]))
    }
  }
  return whole
}

// Makes the loudest sample `peak`, and lets the end fade out.
function master(sound, peak) {
  const loudest = sound.reduce((most, x) => Math.max(most, Math.abs(x)), 1e-9)
  const fade = Math.min(sound.length, 0.03 * RATE)
  return sound.map((x, i) => x * peak / loudest * Math.min(1, (sound.length - 1 - i) / fade))
}

// Takes away what is above `cutoff(t)`.
function muffle(sound, cutoff) {
  let [a, b] = [0, 0]
  return sound.map((x, i) => {
    const k = 1 - Math.exp(-TAU * cutoff(i / RATE) / RATE)
    a += k * (x - a)
    return b += k * (a - b)
  })
}

// Puts a sound in a stone hall.
function hall(sound, { seconds = 1.5, wet = 0.3 }) {
  const dry = mix([{ sound }, { sound: silence(sound.length / RATE + seconds) }])
  const echo = new Float32Array(dry.length)
  for (const delay of [0.0297, 0.0371, 0.0411, 0.0437]) {
    const lag = Math.round(delay * RATE)
    const line = new Float32Array(dry.length)
    const keep = 0.001 ** (delay / seconds)
    let dull = 0
    for (let i = 0; i < dry.length; i++) {
      dull += 0.45 * ((i >= lag ? line[i - lag] : 0) - dull)
      line[i] = dry[i] + keep * dull
      echo[i] += line[i] / 4
    }
  }
  for (const delay of [0.005, 0.0017]) {
    const lag = Math.round(delay * RATE)
    const past = Float32Array.from(echo)
    for (let i = lag; i < echo.length; i++) echo[i] = -0.7 * past[i] + past[i - lag] + 0.7 * echo[i - lag]
  }
  return dry.map((x, i) => (1 - wet) * x + wet * echo[i])
}

const saw = phase => 2 * (phase - Math.floor(phase + 0.5))

// Players who hold a note, a little out of tune with each other.
function section(pitch, seconds, { attack, release, players = 4, vibrato = 0.003, bend = () => 1 }) {
  const random = randomFrom(`section ${pitch}`)
  const each = Array.from({ length: players }, () => ({ phase: random(), tune: 1 + 0.008 * (random() - 0.5), rate: 4.6 + random() }))
  return make(seconds, t => {
    let sum = 0
    for (const player of each) {
      player.phase += pitch * player.tune * bend(t) * (1 + vibrato * Math.sin(TAU * player.rate * t)) / RATE
      sum += saw(player.phase)
    }
    return sum / players * Math.min(1, t / attack, (seconds - t) / release)
  })
}

const drum = (pitch, seconds) => make(seconds, t =>
  Math.sin(TAU * pitch * (t + 0.03 * (1 - Math.exp(-t / 0.03)))) * Math.min(1, t / 0.002) * Math.exp(-6.9 * t / seconds))

// A sudden blow, by brass and a drum.
function stab() {
  const brass = mix([-33, -27, -22, -21, -15, -10].map(n => ({ sound: section(note(n), 0.75, { attack: 0.012, release: 0.5 }) })))
  const blare = muffle(brass, t => 500 + 5200 * Math.exp(-t / 0.13))
  return master(hall(mix([{ sound: blare }, { sound: drum(55, 0.9), gain: 1.4 }]), { seconds: 1.3, wet: 0.3 }), 0.8)
}

// A blade that slides out of its sheath for `seconds`, and then rings.
function blade(seconds) {
  const random = randomFrom('blade')
  const hiss = make(seconds + 0.08, () => 2 * random() - 1)
  const dull = muffle(hiss, t => 1500 + 5500 * t / seconds)
  const scrape = hiss.map((x, i) => {
    const t = i / RATE
    return (x - dull[i]) * (t < seconds ? (t / seconds) ** 1.5 : Math.exp(-(t - seconds) / 0.015))
  })
  const ring = make(1.3, t => Math.min(1, t / 0.002) * [1240, 1253, 2170, 3390, 4730, 6180].reduce((sum, pitch, i) =>
    sum + Math.sin(TAU * pitch * t) * Math.exp(-(3 + 1.2 * i) * t) / (1 + 0.4 * i), 0))
  return mix([{ sound: master(scrape, 0.7) }, { sound: master(ring, 0.6), at: seconds }])
}

// Steel is drawn in the dark, and two drums beat.
function ambush() {
  const drawn = 0.24
  return master(hall(mix([
    { sound: blade(drawn) }, { sound: drum(62, 0.5), at: drawn, gain: 0.9 }, { sound: drum(48, 0.9), at: drawn + 0.17, gain: 1.2 },
  ]), { seconds: 1.4, wet: 0.35 }), 0.75)
}

// Chords, as [semitones, at, seconds], by low strings.
const strings = (chords, cutoff) => muffle(mix(chords.flatMap(([notes, at, seconds]) =>
  notes.map(n => ({ sound: section(note(n), seconds, { attack: 0.35, release: 0.7, vibrato: 0.004 }), at })))), () => cutoff)

// Three slow chords, for the dead.
function dirge() {
  const chords = [[[-33, -21, -14, -9, -6], 0, 1.7], [[-37, -25, -13, -9, -6], 1.1, 1.7], [[-40, -28, -16, -13, -9], 2.2, 2.6]]
  return master(hall(mix([{ sound: strings(chords, 750) }, { sound: drum(41, 1.2), gain: 1.2 }, { sound: drum(41, 1.6), at: 2.2, gain: 1.2 }]), { seconds: 2, wet: 0.4 }), 0.7)
}

// Something that is struck and rings by its modes, as [pitch, gain, seconds].
const struck = (seconds, modes) => make(seconds, t => Math.min(1, t / 0.0008) *
  modes.reduce((sum, [pitch, gain, length]) => sum + gain * Math.sin(TAU * pitch * t) * Math.exp(-6.9 * t / length), 0))

// A piece of wood, with felt under it, is put on a board. It is larger if `size` is.
function knock(size = 1) {
  const random = randomFrom('knock')
  const tap = muffle(make(0.03, t => (2 * random() - 1) * Math.exp(-t / 0.004)), () => 3200 / size)
  const body = struck(0.2, [[175, 1, 0.13], [410, 0.75, 0.09], [890, 0.4, 0.05], [1630, 0.18, 0.03]].map(([pitch, ...rest]) => [pitch / size, ...rest]))
  return mix([{ sound: master(body, 0.8) }, { sound: master(tap, 0.5) }])
}

const room = sound => hall(sound, { seconds: 0.35, wet: 0.12 })
const move = () => master(room(knock()), 0.45)
// Two pieces clack, and one of them is put down.
const clack = () => mix([{ sound: knock(0.6), gain: 0.8 }, { sound: knock(1.15), at: 0.075 }])
const capture = () => master(room(clack()), 0.55)
// A piece is put down, and an iron bell warns the king.
const bell = () => struck(1.4, [[392, 1, 1.2], [415, 0.55, 1], [932, 0.5, 0.7], [1180, 0.35, 0.5], [2090, 0.2, 0.25]])
const check = () => master(hall(mix([{ sound: knock() }, { sound: master(bell(), 0.6) }]), { seconds: 0.9, wet: 0.25 }), 0.55)

// A tiny bell. Its second mode dies away sooner.
const sparkle = pitch => make(0.9, t =>
  Math.min(1, t / 0.002) * (Math.sin(TAU * pitch * t) * Math.exp(-6.9 * t / 0.9) + 0.25 * Math.sin(TAU * 2.76 * pitch * t) * Math.exp(-6.9 * t / 0.3)))

// Many tiny bells in a row, rising.
function chimes(count, seconds, random) {
  return mix(Array.from({ length: count }, (_, i) => ({
    sound: sparkle(1900 * 3.2 ** ((i + random()) / count)), at: seconds * (i + 0.7 * random()) / count, gain: 0.4 + 0.6 * random(),
  })))
}

// Recordings one after another, never the same twice in a row, each a little different.
function scatter(recordings, count, seconds, random) {
  let last = -1
  return mix(Array.from({ length: count }, (_, i) => {
    const step = last < 0 ? 0 : 1 + Math.floor(random() * (recordings.length - 1))
    last = last < 0 ? Math.floor(random() * recordings.length) : (last + step) % recordings.length
    return {
      sound: recordings[last], at: i ? seconds * (i + 0.6 * (random() - 0.5)) / count : 0,
      gain: (0.55 + 0.45 * random()) * (1 - 0.4 * i / count), speed: 0.86 + 0.3 * random(),
    }
  }))
}

// How loud the coins are next to the chimes.
const COINS = 1.6

// Chimes with coins over them, for much loot. They go on for longer when there is more, up to
// about what opens a level.
function treasure(count, recordings, random) {
  const size = Math.min(1, Math.max(0, Math.log(count / 5) / Math.log(20)))
  const seconds = 0.5 + 1.9 * size
  const bells = hall(chimes(Math.round(9 + 36 * size), seconds, random), { seconds: 1.8, wet: 0.35 })
  const clatter = scatter(recordings.map(sound => master(sound, 1)), Math.round(3 + 13 * size), seconds, random)
  return master(mix([{ sound: master(bells, 0.5) }, { sound: master(clatter, 0.6), gain: COINS }]), 0.4 + 0.2 * size)
}

function loot(count, { coins }, random) {
  if (count > 5) return treasure(count, coins, random)
  const fitting = count > 1 ? coins.slice(2) : coins.slice(0, 2)
  return master(fitting[Math.floor(random() * fitting.length)], 0.9)
}

// The sound of a cue, as in cues.js. The `recordings` are { coins, portal }, where the
// first two `coins` are small and the others larger.
export function soundOf({ kind, count }, recordings, random = Math.random) {
  const portal = (_, recordings) => master(recordings.portal, 0.6)
  return { move, capture, check, loot, portal, mistake: stab, ambush, death: dirge }[kind](count, recordings, random)
}
