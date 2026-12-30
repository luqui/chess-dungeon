// What differs between a browser and the apps, which Capacitor makes. `backup` is as in progress.js, or null.
const plugins = globalThis.Capacitor?.isNativePlatform?.() ? globalThis.Capacitor.Plugins : null

export const backup = plugins && {
  async load() {
    const { keys } = await plugins.Preferences.keys()
    const values = await Promise.all(keys.map(key => plugins.Preferences.get({ key })))
    return Object.fromEntries(keys.map((key, i) => [key, values[i].value]))
  },
  set: (key, value) => plugins.Preferences.set({ key, value }),
  remove: key => plugins.Preferences.remove({ key }),
}

// Gives the player a file to keep.
export async function handOver(name, text) {
  if (!plugins) {
    const href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    Object.assign(document.createElement('a'), { href, download: name }).click()
    return setTimeout(() => URL.revokeObjectURL(href), 60_000)
  }
  const { uri } = await plugins.Filesystem.writeFile({ path: name, data: text, directory: 'CACHE', encoding: 'utf8' })
  // Closing the sheet without a choice is reported as an error.
  await plugins.Share.share({ files: [uri] }).catch(error => { if (!/cancel/i.test(error.message)) throw error })
}
