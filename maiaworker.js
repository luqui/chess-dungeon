import { loadMaia } from './maia.js'
import { lichessBlitz } from './ratings.js'
import { serve } from './remote.js'

let loading = null

function maia() {
  loading ??= fetch('vendor/maia/maia3-5m.onnx').then(async response => {
    if (!response.ok) throw new Error('the opponent could not load')
    return loadMaia(await response.arrayBuffer())
  }).catch(error => {
    loading = null
    throw error
  })
  return loading
}

// It is large, so it is on its way before anyone asks.
maia().catch(() => {})
serve(self, async (rating, moves) => (await maia())(lichessBlitz(rating), moves))
