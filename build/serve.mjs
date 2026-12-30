import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, relative } from 'node:path'

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.json': 'application/json' }

// Answers requests on this machine by `answer(request, response)`, as { url, close }.
export async function listen(answer, port = 0) {
  const server = createServer(answer)
  await new Promise(ready => server.listen(port, '127.0.0.1', ready))
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() }
}

// Serves the files of a directory. Those in `instead` have another text.
export const serve = (directory, { instead = {}, port } = {}) =>
  listen(async (request, response) => {
    const path = join(directory, new URL(request.url, 'http://game').pathname.replace(/\/$/, '/index.html'))
    try {
      const content = instead[relative(directory, path)] ?? await readFile(path)
      response.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(content)
    } catch { response.writeHead(404).end() }
  }, port)
