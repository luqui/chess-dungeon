import { createServer } from './server.js'

let serve = null
export default {
  fetch(request, env) {
    serve ??= createServer({ db: env.DB, env })
    return serve(request)
  },
}
