// The large files that the game takes before it can start, with their sizes, as a server that compresses them does not tell those.
export const PARTS = {
  'book.json': 3065958,
  'vendor/maia/maia3-5m.onnx': 5503730,
  'vendor/onnxruntime/ort-wasm-simd-threaded.wasm': 14848852,
  'vendor/stockfish/stockfish-19-lite-single.wasm': 1845971,
}

// Gets files of about the given `sizes`, as { name: Blob }. `onShare` hears how much of all is there, from 0 to 1.
export async function download(sizes, onShare, fetch = globalThis.fetch) {
  const total = Object.values(sizes).reduce((sum, size) => sum + size, 0)
  const got = Object.fromEntries(Object.keys(sizes).map(name => [name, 0]))
  const tell = () => onShare(Math.min(1, Object.values(got).reduce((sum, bytes) => sum + bytes, 0) / total))
  return Object.fromEntries(await Promise.all(Object.entries(sizes).map(async ([name, size]) => {
    const response = await fetch(name)
    if (!response.ok) throw new Error(`${name} could not load`)
    const chunks = []
    let bytes = 0
    for (const reader = response.body.getReader(); ;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      bytes += value.length
      got[name] = Math.min(size, bytes)
      tell()
    }
    got[name] = size
    tell()
    return [name, new Blob(chunks, { type: name.endsWith('.wasm') ? 'application/wasm' : '' })]
  })))
}
