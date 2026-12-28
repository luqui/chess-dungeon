import { connect } from './remote.js'
import { RATE } from './sfx.js'

const COINS = [1, 2, 3, 4].map(n => `sfx/coin-${n}.mp3`)
const PORTAL = 'sfx/portal.mp3'
// Browsers only allow sound once the page has been used.
const GESTURES = ['pointerup', 'keydown']

// Those that are heard so often that each time is a little different, by how much their speed varies.
const VARIED = ['move', 'capture']
const VARIATION = 0.08

async function record(url) {
  const data = await (await fetch(url)).arrayBuffer()
  return (await new OfflineAudioContext(1, 1, RATE).decodeAudioData(data)).getChannelData(0)
}

// Plays the sounds of cues, as in cues.js, while it `isOn`.
export class Speaker {
  #context = null
  #volume = null
  #isOn = true
  #make = connect(new Worker('sfxworker.js', { type: 'module' }))
  #recordings = Promise.all([PORTAL, ...COINS].map(record)).then(([portal, ...coins]) => ({ portal, coins }))
  // Sounds that are always the same are made ahead.
  #made = new Map([...VARIED, 'check', 'mistake', 'ambush', 'death'].map(kind => [kind, this.#make({ kind })]))

  constructor() {
    for (const sounds of [this.#recordings, ...this.#made.values()]) sounds.catch(console.error)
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
      const samples = await (this.#made.get(cue.kind) ?? this.#make(cue, await this.#recordings))
      const buffer = new AudioBuffer({ length: samples.length, sampleRate: RATE })
      buffer.copyToChannel(samples, 0)
      const source = new AudioBufferSourceNode(this.#context, { buffer, playbackRate: VARIED.includes(cue.kind) ? 1 + VARIATION * (2 * Math.random() - 1) : 1 })
      source.connect(this.#volume)
      source.start()
    } catch (error) {
      console.error(error)
    }
  }
}
