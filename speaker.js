import { connect } from './remote.js'
import { RATE } from './sfx.js'

const FILES = {
  portal: ['portal'], coins: ['coin-1', 'coin-2', 'coin-3', 'coin-4'],
  pieces: ['piece-1', 'piece-2', 'piece-3', 'piece-4'], clacks: ['clack-1', 'clack-2'],
}
// Those that are heard so often that they have several takes.
const VARIED = ['move', 'capture', 'check']
// Browsers only allow sound once the page has been used.
const GESTURES = ['pointerup', 'keydown']

async function record(name) {
  const data = await (await fetch(`sfx/${name}.mp3`)).arrayBuffer()
  return (await new OfflineAudioContext(1, 1, RATE).decodeAudioData(data)).getChannelData(0)
}

// Plays the sounds of cues, as in cues.js, while it `isOn`. A cue may ask for a `take`, and else gets any.
export class Speaker {
  #context = null
  #volume = null
  #isOn = true
  #make = connect(new Worker('sfxworker.js', { type: 'module' }))
  #files = Object.fromEntries(Object.entries(FILES).map(([kind, names]) => [kind, Promise.all(names.map(record))]))
  #recordings = Promise.all([this.#files.portal, this.#files.coins]).then(([[portal], coins]) => ({ portal, coins }))
  #ofBoard = Promise.all([this.#files.pieces, this.#files.clacks]).then(([pieces, clacks]) => ({ pieces, clacks }))
  // Sounds that do not depend on the game are made ahead, with every take of them.
  #made = new Map([
    ...['mistake', 'ambush', 'death'].map(kind => [kind, [this.#make({ kind })]]),
    ...VARIED.map(kind => [kind, FILES.pieces.map(async (_, take) => this.#make({ kind, take }, await this.#ofBoard))]),
  ])

  constructor() {
    for (const sounds of [this.#recordings, ...[...this.#made.values()].flat()]) sounds.catch(console.error)
    for (const gesture of GESTURES) document.addEventListener(gesture, () => this.#wake(), { capture: true })
  }

  set isOn(value) {
    this.#isOn = value
    if (this.#volume) this.#volume.gain.value = value ? 1 : 0
  }

  #wake() {
    if (!this.#context) {
      this.#context = new AudioContext()
      this.#volume = new GainNode(this.#context, { gain: this.#isOn ? 1 : 0 })
      this.#volume.connect(this.#context.destination)
    }
    if (this.#context.state !== 'running') this.#context.resume()
  }

  async play(cue) {
    if (!this.#isOn || this.#context?.state !== 'running') return
    try {
      const takes = this.#made.get(cue.kind)
      const samples = await (takes?.[cue.take ?? Math.floor(Math.random() * takes.length)] ?? this.#make(cue, await this.#recordings))
      const buffer = new AudioBuffer({ length: samples.length, sampleRate: RATE })
      buffer.copyToChannel(samples, 0)
      const source = new AudioBufferSourceNode(this.#context, { buffer })
      source.connect(this.#volume)
      source.start()
    } catch (error) {
      console.error(error)
    }
  }
}
