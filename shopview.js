import { FREE_POSITIONS } from './shop.js'
import { shop as words } from './voice.js'

const button = (text, act, isPrimary = false) => {
  const element = Object.assign(document.createElement('button'), { type: 'button', textContent: text, className: isPrimary ? 'primary' : '' })
  element.addEventListener('click', act)
  return element
}

const priceText = ({ amount, currency }) => {
  const format = new Intl.NumberFormat(undefined, { style: 'currency', currency })
  return format.format(amount / 10 ** format.resolvedOptions().maximumFractionDigits)
}

const CHECKS = 15
const CHECK_MS = 2000

// What tells in town how much is left of the trial, the dialog that offers the full game, and the parts of the settings about the account and for choosing a level, which only the full game has. `positions()` tells how many were explored.
export class ShopView {
  constructor({ trial, dialog, settings, levels, cloud, positions, go = url => location.assign(url) }) {
    Object.assign(this, { trial, dialog, settings, levels, cloud, positions, go })
    const part = name => settings.querySelector(`.${name}`)
    this.dungeons = part('dungeons')
    for (const way of [part('get'), trial.querySelector('button')]) way.addEventListener('click', () => this.offer())
    this.dungeons.addEventListener('change', event => {
      event.stopPropagation()
      this.#change(() => cloud.open(this.dungeons.value))
    })
    const named = act => (question, before) => {
      const name = prompt(question, before)?.trim().slice(0, 40)
      if (name) this.#change(() => act(name))
    }
    part('new').addEventListener('click', () => named(name => cloud.create(name))(words.nameNew, ''))
    part('rename').addEventListener('click', () => named(name => cloud.rename(name))(words.rename, cloud.dungeon.name))
    part('delete').addEventListener('click', () => { if (confirm(words.remove(cloud.dungeon.name))) this.#change(() => cloud.remove()) })
    part('sign-out').addEventListener('click', () => this.#change(() => cloud.signOut()))
    part('forget').addEventListener('click', () => { if (confirm(words.forget)) this.#change(() => cloud.deleteAccount()) })
  }

  async #change(act) {
    this.settings.disabled = true
    try { await act() } catch (error) { alert(words.failure(error.message)) }
    this.settings.disabled = false
    this.draw()
  }

  drawTrial() {
    const { trial, cloud } = this
    trial.hidden = cloud.hasFullGame
    trial.querySelector('.left').textContent = words.left(Math.max(0, FREE_POSITIONS - this.positions()))
    trial.querySelector('button').textContent = this.#way
  }

  get #way() { return this.cloud.hasInvite ? words.signIn : words.get }

  draw() {
    const { settings, levels, cloud } = this
    this.drawTrial()
    levels.hidden = !cloud.hasFullGame
    settings.hidden = !cloud.server
    settings.querySelector('.get').hidden = cloud.isPaid
    settings.querySelector('.get').textContent = this.#way
    for (const element of settings.querySelectorAll('.paid')) element.hidden = !cloud.isPaid || !cloud.dungeon
    for (const element of settings.querySelectorAll('.account')) element.hidden = !cloud.isSignedIn
    settings.querySelector('.who').textContent = cloud.account?.email ?? ''
    if (!cloud.dungeon) return
    const { id, name } = cloud.dungeon
    const others = cloud.dungeons.filter(dungeon => dungeon.id !== id)
    this.dungeons.replaceChildren(...[{ id, name }, ...others].sort((a, b) => a.name.localeCompare(b.name))
      .map(dungeon => new Option(dungeon.name, dungeon.id, false, dungeon.id === id)))
  }

  #show({ title, detail }, ...ways) {
    this.dialog.querySelector('h2').textContent = title
    this.dialog.querySelector('p').textContent = detail
    this.dialog.querySelector('.choices').replaceChildren(...ways)
    if (!this.dialog.open) this.dialog.showModal()
  }

  // Offers the full game: to sign in, for those who are invited, and else to buy it.
  async offer() {
    const { cloud } = this
    const { hasInvite } = cloud
    const limit = this.positions() >= FREE_POSITIONS ? FREE_POSITIONS : null
    try {
      const { price, providers } = await cloud.offer()
      const wantsToBuy = !hasInvite
      this.#show(words.offer({ hasInvite, limit, price: priceText(price) }), ...(cloud.isSignedIn && wantsToBuy
        ? [button(words.buy, () => this.buy(), true)]
        : providers.map(name => button(words.continueWith(name), () => this.go(cloud.signInAt(name, { wantsToBuy })), true))))
    } catch (error) {
      console.error(error)
      this.#show(words.unreachable)
    }
  }

  async buy() {
    try { this.go(await this.cloud.checkoutAt()) } catch (error) {
      console.error(error)
      this.#show(words.unreachable)
    }
  }

  // Waits until the server has heard of a payment that was just made.
  async welcome() {
    const { cloud } = this
    for (let i = 0; i < CHECKS && !cloud.isPaid; i++) {
      this.#show(words.waiting)
      await new Promise(resolve => setTimeout(resolve, CHECK_MS))
      await cloud.sync().catch(console.error)
    }
    this.draw()
    this.#show(cloud.isPaid ? words.thanks : words.late)
  }
}
