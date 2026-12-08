/**
 * YAMNet up to its 1,024-value embedding, in plain JavaScript (software plan W3): a MobileNet v1 of
 * one 3x3 convolution and 13 depthwise-separable blocks, each followed by ReLU, then a global
 * average. Batch normalisation is already folded into the weights (`vigilia.sound.web_export`).
 * Layout is height x width x channels, as in TensorFlow, with TensorFlow's "same" padding.
 *
 * It must reproduce TensorFlow's embeddings on the reference signals
 * (`tests/reference_cases/sound_web.json.gz`).
 */

function view(buffer, entry, shape) {
  const array = new Float32Array(buffer, entry.offset * 4, entry.length);
  if (shape && entry.shape.join("x") !== shape.join("x")) {
    throw new Error(`weights have shape ${entry.shape.join("x")}, expected ${shape.join("x")}`);
  }
  return array;
}

/** TensorFlow "same" padding: output size and padding before. */
function same(size, kernel, stride) {
  const out = Math.ceil(size / stride);
  const total = Math.max((out - 1) * stride + kernel - size, 0);
  return [out, Math.floor(total / 2)];
}

/** Full 3x3 convolution with bias and ReLU (the first layer). */
function conv(input, h, w, cin, layer) {
  const [kh, kw] = layer.kernel;
  const { stride, filters: cout } = layer;
  const [oh, top] = same(h, kh, stride);
  const [ow, left] = same(w, kw, stride);
  const out = new Float32Array(oh * ow * cout);
  const acc = new Float64Array(cout);
  for (let oy = 0; oy < oh; oy++) {
    for (let ox = 0; ox < ow; ox++) {
      acc.set(layer.bias);
      for (let ky = 0; ky < kh; ky++) {
        const iy = oy * stride + ky - top;
        if (iy < 0 || iy >= h) continue;
        for (let kx = 0; kx < kw; kx++) {
          const ix = ox * stride + kx - left;
          if (ix < 0 || ix >= w) continue;
          for (let ci = 0; ci < cin; ci++) {
            const v = input[(iy * w + ix) * cin + ci];
            if (v === 0) continue;
            const base = ((ky * kw + kx) * cin + ci) * cout;
            for (let co = 0; co < cout; co++) acc[co] += v * layer.weights[base + co];
          }
        }
      }
      const o = (oy * ow + ox) * cout;
      for (let co = 0; co < cout; co++) out[o + co] = acc[co] > 0 ? acc[co] : 0;
    }
  }
  return [out, oh, ow, cout];
}

/** Depthwise 3x3 convolution with bias and ReLU. */
function depthwise(input, h, w, c, layer) {
  const [kh, kw] = layer.kernel;
  const { stride } = layer;
  const [oh, top] = same(h, kh, stride);
  const [ow, left] = same(w, kw, stride);
  const out = new Float32Array(oh * ow * c);
  const acc = new Float64Array(c);
  const weights = layer.depthwise;
  for (let oy = 0; oy < oh; oy++) {
    for (let ox = 0; ox < ow; ox++) {
      acc.set(layer.depthwiseBias);
      for (let ky = 0; ky < kh; ky++) {
        const iy = oy * stride + ky - top;
        if (iy < 0 || iy >= h) continue;
        for (let kx = 0; kx < kw; kx++) {
          const ix = ox * stride + kx - left;
          if (ix < 0 || ix >= w) continue;
          const ib = (iy * w + ix) * c;
          const wb = (ky * kw + kx) * c;
          for (let ch = 0; ch < c; ch++) acc[ch] += input[ib + ch] * weights[wb + ch];
        }
      }
      const o = (oy * ow + ox) * c;
      for (let ch = 0; ch < c; ch++) out[o + ch] = acc[ch] > 0 ? acc[ch] : 0;
    }
  }
  return [out, oh, ow];
}

/** 1x1 convolution with bias and ReLU; skips zero inputs, which ReLU makes common. */
function pointwise(input, pixels, cin, layer) {
  const cout = layer.filters;
  const out = new Float32Array(pixels * cout);
  const acc = new Float64Array(cout);
  const weights = layer.pointwise;
  for (let p = 0; p < pixels; p++) {
    acc.set(layer.pointwiseBias);
    const ib = p * cin;
    for (let ci = 0; ci < cin; ci++) {
      const v = input[ib + ci];
      if (v === 0) continue;
      const wb = ci * cout;
      for (let co = 0; co < cout; co++) acc[co] += v * weights[wb + co];
    }
    const o = p * cout;
    for (let co = 0; co < cout; co++) out[o + co] = acc[co] > 0 ? acc[co] : 0;
  }
  return out;
}

/** The network, from the exported manifest and its binary weights (an ArrayBuffer). */
export class Yamnet {
  constructor(manifest, buffer) {
    if (buffer.byteLength !== manifest.binary.bytes) {
      throw new Error("the YAMNet weights file has the wrong size");
    }
    this.params = manifest.params;
    this.melMatrix = view(buffer, manifest.mel_matrix);
    let channels = 1;
    this.layers = manifest.layers.map((entry) => {
      const [kh, kw] = entry.kernel;
      const layer = { kind: entry.kind, kernel: entry.kernel, stride: entry.stride, filters: entry.filters };
      if (entry.kind === "conv") {
        layer.weights = view(buffer, entry.weights, [kh, kw, channels, entry.filters]);
        layer.bias = view(buffer, entry.bias, [entry.filters]);
      } else {
        layer.depthwise = view(buffer, entry.depthwise, [kh, kw, channels]);
        layer.depthwiseBias = view(buffer, entry.depthwise_bias, [channels]);
        layer.pointwise = view(buffer, entry.pointwise, [channels, entry.filters]);
        layer.pointwiseBias = view(buffer, entry.pointwise_bias, [entry.filters]);
      }
      channels = entry.filters;
      return Object.freeze(layer);
    });
    this.embeddingSize = channels;
  }

  /** The embedding of one log-mel patch (frames x bands). */
  embed(patch) {
    let h = this.params.patch_frames;
    let w = this.params.mel_bands;
    let c = 1;
    let x = patch;
    for (const layer of this.layers) {
      if (layer.kind === "conv") {
        [x, h, w, c] = conv(x, h, w, c, layer);
      } else {
        [x, h, w] = depthwise(x, h, w, c, layer);
        x = pointwise(x, h * w, c, layer);
        c = layer.filters;
      }
    }
    const embedding = new Float32Array(c);
    const pixels = h * w;
    for (let ch = 0; ch < c; ch++) {
      let sum = 0;
      for (let p = 0; p < pixels; p++) sum += x[p * c + ch];
      embedding[ch] = sum / pixels;
    }
    return embedding;
  }
}
