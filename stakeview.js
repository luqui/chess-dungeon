import { animate } from './dungeonview.js'
import { departures, fly } from './flight.js'
import { lootPiece, lootPile, pileOf, spotIn } from './loot.js'
import { captions } from './voice.js'

// How big the elos are in flight, next to those in the pile.
const SCALE = 1.5

const isStill = matchMedia('(prefers-reduced-motion: reduce)')

// Shows the elos that the trainee carries, on an element. New ones may fly there over `sky`, and count once they land.
export class StakeView {
  #element
  #sky
  #elos = []
  // What calls off the flight of each elo that is on its way, by its index.
  #flights = new Map()

  constructor(element, sky) {
    this.#element = element
    this.#sky = sky
  }

  // Shows these elos. Those that are new come from a point in the window, if one is given.
  show(elos, from = null) {
    const before = this.#elos.length
    if (elos.length < before) this.#callOff()
    this.#elos = [...elos]
    const pile = this.#draw()
    if (elos.length <= before) return
    if (from && !isStill.matches) this.#send(before, from, pile)
    else this.#mark()
  }

  #callOff() {
    this.#flights.forEach(callOff => callOff())
    this.#flights.clear()
  }

  // Sends the elos from an index on to their places in the pile, which is drawn as it will be.
  #send(start, from, pile) {
    const pieces = pileOf(this.#elos).pieces.slice(start)
    const delays = departures(pieces.length)
    const size = SCALE * parseFloat(getComputedStyle(pile).fontSize)
    pieces.forEach((piece, i) => {
      const sprite = lootPiece(piece)
      sprite.style.fontSize = `${size}px`
      this.#flights.set(start + i, fly(this.#sky, sprite, { from, to: spotIn(pile, piece), delay: delays[i] }, () => {
        this.#flights.delete(start + i)
        this.#draw()
        if (!i) this.#mark()
      }))
    })
    this.#draw()
  }

  #draw() {
    const pile = lootPile(this.#elos, i => !this.#flights.has(i))
    this.#element.replaceChildren(pile, captions.stake(this.#elos.length - this.#flights.size))
    return pile
  }

  #mark() { animate(this.#element, 'more') }
}
