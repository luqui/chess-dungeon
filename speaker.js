import { connect } from './remote.js'
import { RATE } from './sfx.js'

const COINS = ['coin-1', 'coin-2', 'coin-3', 'coin-4']
const SINGLE = ['portal', 'move', 'capture', 'swords', 'ambush', 'level']
// Sounds that are always the same are made ahead.
const FIXED = ['portal', 'move', 'capture', 'check', 'mistake', 'ambush', 'death', 'level']
// Browsers only allow sound once the page has been used.
const GESTURES = ['pointerup', 'keydown']

async function record(name) {
  const data = await (await fetch(`sfx/${name}.mp3`)).arrayBuffer()
  return (await new OfflineAudioContext(1, 1, RATE).decodeAudioData(data)).getChannelData(0)
}

// Plays the sounds of cues, as in cues.js, while it `isOn`.
export class Speaker {
  #context = null
  #volume = null
  #isOn = true
  #make = connect(new Worker('sfxworker.js', { type: 'module' }))
  #coins = Promise.all(COINS.map(record))
  #singles = Promise.all(SINGLE.map(record)).then(sounds => Object.fromEntries(sounds.map((sound, i) => [SINGLE[i], sound])))
  #made = new Map(FIXED.map(kind => [kind, this.#singles.then(singles => this.#make({ kind }, singles))]))

  constructor() {
    for (const sounds of [this.#coins, ...this.#made.values()]) sounds.catch(console.error)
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
      const samples = await (this.#made.get(cue.kind) ?? this.#make(cue, { coins: await this.#coins }))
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
