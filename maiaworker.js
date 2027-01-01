import { loadMaia } from './maia.js'
import { lichessBlitz } from './ratings.js'
import { serve } from './remote.js'

// The addresses of the network and of what runs it come with that of this worker.
const maia = Promise.all(['network', 'runtime'].map(async name =>
  (await fetch(new URLSearchParams(location.hash.slice(1)).get(name))).arrayBuffer())).then(files => loadMaia(...files))
maia.catch(() => {})
serve(self, async (rating, moves) => (await maia)(lichessBlitz(rating), moves))
