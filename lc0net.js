// Evaluates the policy of a small Leela Chess Zero network: a stack of 3x3
// convolutions over the board, with squeeze-and-excitation, as used by Maia.

const SIZE = 8
const SQUARES = SIZE * SIZE
const PADDED = SIZE + 2
const EPSILON = 1e-5

// A protobuf message as { field: [values] }, with submessages left as bytes.
function parseMessage(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const fields = {}
  let i = 0
  const varint = () => {
    let value = 0
    for (let scale = 1; ; scale *= 128) {
      const byte = bytes[i++]
      value += (byte & 127) * scale
      if (byte < 128) return value
    }
  }
  while (i < bytes.length) {
    const tag = varint()
    const type = tag & 7
    let value
    if (type === 0) value = varint()
    else if (type === 1) i += 8
    else if (type === 5) { value = view.getFloat32(i, true); i += 4 }
    else if (type === 2) { const n = varint(); value = bytes.subarray(i, i += n) }
    else throw new Error(`unsupported protobuf wire type ${type}`)
    ;(fields[tag >>> 3] ??= []).push(value)
  }
  return fields
}

// Weights are stored as 16-bit fractions of the range from min to max.
function parseLayer(bytes) {
  const { 1: [min], 2: [max], 3: [data] } = parseMessage(bytes)
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  return Float32Array.from({ length: data.length / 2 }, (_, i) => min + (max - min) * view.getUint16(2 * i, true) / 65535)
}

const layersOf = bytes => Object.fromEntries(
  Object.entries(parseMessage(bytes)).map(([field, [layer]]) => [field, parseLayer(layer)]))

// A convolution, with any batch normalisation folded into its weights and biases.
function parseConv(bytes) {
  const { 1: weights, 2: bias, 3: means, 4: variances, 5: gammas, 6: betas } = layersOf(bytes)
  const outputs = (bias ?? means).length
  const inputs = weights.length / 9 / outputs
  if (!means) return { weights, biases: bias, inputs, outputs }
  const biases = new Float32Array(outputs)
  for (let o = 0; o < outputs; o++) {
    const scale = gammas[o] / Math.sqrt(variances[o] + EPSILON)
    biases[o] = betas[o] + ((bias?.[o] ?? 0) - means[o]) * scale
    for (let k = o * inputs * 9; k < (o + 1) * inputs * 9; k++) weights[k] *= scale
  }
  return { weights, biases, inputs, outputs }
}

function convolve({ weights, biases, inputs, outputs }, x) {
  const padded = new Float32Array(inputs * PADDED * PADDED)
  for (let c = 0; c < inputs; c++) {
    for (let row = 0; row < SIZE; row++) {
      const from = c * SQUARES + row * SIZE
      padded.set(x.subarray(from, from + SIZE), c * PADDED * PADDED + (row + 1) * PADDED + 1)
    }
  }
  const y = new Float32Array(outputs * SQUARES)
  for (let o = 0, k = 0; o < outputs; o++) {
    const out = o * SQUARES
    y.fill(biases[o], out, out + SQUARES)
    for (let c = 0; c < inputs; c++, k += 9) {
      const a = weights[k], b = weights[k + 1], d = weights[k + 2]
      const e = weights[k + 3], f = weights[k + 4], g = weights[k + 5]
      const h = weights[k + 6], i = weights[k + 7], j = weights[k + 8]
      for (let row = 0; row < SIZE; row++) {
        let p = c * PADDED * PADDED + row * PADDED
        for (let q = out + row * SIZE; q < out + (row + 1) * SIZE; q++, p++) {
          y[q] += a * padded[p] + b * padded[p + 1] + d * padded[p + 2]
            + e * padded[p + PADDED] + f * padded[p + PADDED + 1] + g * padded[p + PADDED + 2]
            + h * padded[p + 2 * PADDED] + i * padded[p + 2 * PADDED + 1] + j * padded[p + 2 * PADDED + 2]
        }
      }
    }
  }
  return y
}

function relu(x) {
  for (let i = 0; i < x.length; i++) if (x[i] < 0) x[i] = 0
  return x
}

const dense = (weights, biases, x) => biases.map((bias, o) => {
  let sum = bias
  for (let i = 0; i < x.length; i++) sum += weights[o * x.length + i] * x[i]
  return sum
})

// Squeeze-and-excitation: scales and shifts each channel by a summary of the board.
function excite({ 1: w1, 2: b1, 3: w2, 4: b2 }, x) {
  const channels = x.length / SQUARES
  const means = Float32Array.from({ length: channels }, (_, c) =>
    x.subarray(c * SQUARES, (c + 1) * SQUARES).reduce((a, b) => a + b) / SQUARES)
  const factors = dense(w2, b2, relu(dense(w1, b1, means)))
  for (let c = 0; c < channels; c++) {
    const scale = 1 / (1 + Math.exp(-factors[c]))
    for (let i = c * SQUARES; i < (c + 1) * SQUARES; i++) x[i] = x[i] * scale + factors[channels + c]
  }
  return x
}

function residual({ conv1, conv2, se }, x) {
  const y = excite(se, convolve(conv2, relu(convolve(conv1, x))))
  for (let i = 0; i < y.length; i++) y[i] += x[i]
  return relu(y)
}

// Reads an uncompressed network file. The result maps input planes to policy
// planes, both laid out as [plane][rank][file].
export function parseNet(bytes) {
  const { 1: [input], 2: blocks, 3: [policy], 11: [policyHead] } = parseMessage(parseMessage(bytes)[10][0])
  const first = parseConv(input)
  const tower = blocks.map(block => {
    const { 1: [conv1], 2: [conv2], 3: [se] } = parseMessage(block)
    return { conv1: parseConv(conv1), conv2: parseConv(conv2), se: layersOf(se) }
  })
  const head = [parseConv(policyHead), parseConv(policy)]
  return planes => {
    const body = tower.reduce((x, block) => residual(block, x), relu(convolve(first, planes)))
    return convolve(head[1], relu(convolve(head[0], body)))
  }
}
