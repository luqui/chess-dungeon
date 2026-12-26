import { loadMaia } from './maia.js'
import { serve } from './remote.js'

const maias = new Map()

function maiaRated(rating) {
  if (!maias.has(rating)) {
    const loading = fetch(`vendor/maia/maia-${rating}.pb.gz`).then(async response => {
      if (!response.ok) throw new Error('the opponent could not load')
      return loadMaia(await response.arrayBuffer())
    })
    loading.catch(() => maias.delete(rating))
    maias.set(rating, loading)
  }
  return maias.get(rating)
}

serve(self, async (rating, moves) => (await maiaRated(String(rating)))(moves))
