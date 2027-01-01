// Usage: node server/play.mjs LIMIT [--phone]
// The game with its shop on this machine, or in the browser of the phone, as an invited friend who is new to it. Sign-ins and payments are pretended, as in standin.mjs.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { listen, serve } from '../build/serve.mjs'
import { FREE_POSITIONS } from '../shop.js'
import { standIn } from './standin.mjs'

export async function play({ port, limit = FREE_POSITIONS } = {}) {
  let it = null
  const shop = await listen(async (request, response) => {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const answer = await it.serve(new Request(new URL(request.url, shop.url), {
      method: request.method, headers: request.headers, ...(chunks.length && { body: Buffer.concat(chunks) }),
    }))
    response.writeHead(answer.status, Object.fromEntries(answer.headers)).end(Buffer.from(await answer.arrayBuffer()))
  })
  const url = shop.url.slice(0, -1)
  const game = await serve(fileURLToPath(new URL('..', import.meta.url)), { port, instead: { 'shop.js': `export const shopFor = () => ({ server: '${url}', seller: 'stripe' })\nexport const FREE_POSITIONS = ${limit}` } })
  it = standIn({ url, gameUrl: game.url })
  return { url: game.url, server: it, shop: url, close() { for (const { close } of [game, shop]) close() } }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const isForPhone = process.argv.includes('--phone')
  // Another port is another place to the browser, where nothing was played yet.
  const { url, shop } = await play({ port: isForPhone ? 0 : 8080, limit: Number(process.argv[2]) })
  const { url: invitation } = await (await fetch(`${shop}/invites`, { method: 'POST', headers: { authorization: 'Bearer admin' }, body: '{}' })).json()
  console.log(`The game: ${url}\nAs an invited friend: ${invitation}`)
  if (isForPhone) {
    const ports = [url, shop].map(address => new URL(address).port)
    const { status } = spawnSync(fileURLToPath(new URL('../apps/phone.sh', import.meta.url)), ['--open', invitation, ...ports], { stdio: 'inherit' })
    if (status) process.exit(status)
  }
}
