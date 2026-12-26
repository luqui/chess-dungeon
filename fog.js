const OCTAVES = [4, 8, 16]

const smooth = t => t * t * (3 - 2 * t)
const mix = (a, b, t) => a + (b - a) * t

// A square of soft noise from 0 to 1, as rows of `size` values. It repeats without seams.
export function noiseTile(size, random) {
  const layers = OCTAVES.map(cells => {
    const grid = Array.from({ length: cells * cells }, random)
    const at = (x, y) => grid[(y % cells) * cells + (x % cells)]
    return (x, y) => {
      const [u, v] = [x * cells / size, y * cells / size]
      const [i, j] = [Math.floor(u), Math.floor(v)]
      const [s, t] = [smooth(u - i), smooth(v - j)]
      return mix(mix(at(i, j), at(i + 1, j), s), mix(at(i, j + 1), at(i + 1, j + 1), s), t)
    }
  })
  const tile = Array.from({ length: size * size }, (_, n) =>
    layers.reduce((sum, layer, k) => sum + layer(n % size, Math.floor(n / size)) / 2 ** (k + 1), 0) / (1 - 2 ** -layers.length))
  return tile
}

// The noise as an image of drifting mist, for a CSS background.
export function fogImage(size = 256) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const context = canvas.getContext('2d')
  const image = context.createImageData(size, size)
  noiseTile(size, Math.random).forEach((value, i) => {
    image.data.set([176, 182, 196, 255 * Math.max(0, value - 0.3) ** 1.3], 4 * i)
  })
  context.putImageData(image, 0, 0)
  return `url(${canvas.toDataURL()})`
}
