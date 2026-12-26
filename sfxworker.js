import { serve } from './remote.js'
import { soundOf } from './sfx.js'

serve(self, async (cue, recordings) => soundOf(cue, recordings))
