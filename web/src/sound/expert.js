/**
 * The frozen sound expert in the browser (software plan W3): YAMNet embeddings, the frozen head,
 * smoothing over 3 frames and calibration, giving one log-likelihood ratio per 0.96 s frame every
 * 0.48 s. The port of `vigilia.sound.head` scoring and `vigilia.replay.validation.SoundModel`.
 *
 * - The head reads float16 embeddings, as it did in training (`f16round`).
 * - Smoothing is a centred moving average over 3 frames, so a frame's value is final once the next
 *   frame exists (about 0.5 s later); at the start and end of a session it averages the frames
 *   that exist, as in Python.
 * - Frame LLR = logit(Platt(smoothed logit)) - logit(prior), with probabilities kept inside
 *   (1e-12, 1 - 1e-12) as in `vigilia.evaluation.binary.logit`.
 * - The sound evidence of a 5-second engine update is the highest frame LLR among the frames that
 *   became final since the previous update (the replays used the frames that start in the update's
 *   5 seconds; live, a frame is final up to about 1.5 s after it starts).
 *
 * No audio, features or embeddings leave the page: only the per-update number goes to the engine.
 */

import { LogMel, padWaveform, patchCount, patchSamples } from "./features.js";

const EPS = 1e-12;

/** Round a float32 value to the nearest float16 value (ties to even), as NumPy's astype does. */
export function f16round(x) {
  if (!Number.isFinite(x) || x === 0) return x;
  const a = Math.abs(x);
  if (a >= 65520) return Math.sign(x) * Infinity;
  let e = Math.floor(Math.log2(a));
  if (2 ** e > a) e -= 1;
  if (2 ** (e + 1) <= a) e += 1;
  if (e < -14) e = -14; // subnormal numbers share the smallest exponent
  const ulp = 2 ** (e - 10);
  const q = a / ulp; // exact: scaling by a power of two
  const low = Math.floor(q);
  const rest = q - low;
  let r = rest > 0.5 ? low + 1 : rest < 0.5 ? low : low % 2 === 0 ? low : low + 1;
  r *= ulp;
  return Math.sign(x) * r;
}

export function sigmoid(x) {
  return 1 / (1 + Math.exp(-x));
}

export function logit(p) {
  const q = Math.min(Math.max(p, EPS), 1 - EPS);
  return Math.log(q) - Math.log1p(-q);
}

/** The frozen head and calibration from the exported manifest and weights. */
export class SoundHead {
  constructor(manifest, buffer) {
    const take = (entry) => new Float32Array(buffer, entry.offset * 4, entry.length);
    const { head, calibration } = manifest;
    this.w1 = take(head.w1);
    this.b1 = take(head.b1);
    this.w2 = take(head.w2);
    this.b2 = take(head.b2);
    [this.inputs, this.hidden] = head.w1.shape;
    if (head.w2.shape[0] !== this.hidden || head.w2.shape[1] !== 1) {
      throw new Error("unexpected head shape");
    }
    this.smoothFrames = head.smooth_frames;
    this.a = calibration.a;
    this.b = calibration.b;
    this.priorLogit = logit(calibration.prior);
    this.threshold = manifest.frame_llr_threshold;
  }

  /** Unsmoothed logit of one frame. */
  frameLogit(embedding) {
    const { w1, b1, w2, b2, inputs, hidden } = this;
    const h = new Float64Array(hidden);
    h.set(b1);
    for (let i = 0; i < inputs; i++) {
      const v = f16round(embedding[i]);
      if (v === 0) continue;
      const base = i * hidden;
      for (let j = 0; j < hidden; j++) h[j] += v * w1[base + j];
    }
    let z = b2[0];
    for (let j = 0; j < hidden; j++) if (h[j] > 0) z += Math.fround(h[j]) * w2[j];
    return z;
  }

  /** Calibrated frame LLR from a smoothed logit. */
  frameLlr(smoothed) {
    return logit(sigmoid(this.a * smoothed + this.b)) - this.priorLogit;
  }
}

/** Centred moving average within one run of frames (edges average over the frames that exist). */
export function smooth(logits, width = 3) {
  const half = Math.floor(width / 2);
  return logits.map((_, i) => {
    const lo = Math.max(i - half, 0);
    const hi = Math.min(i + half + 1, logits.length);
    let sum = 0;
    for (let k = lo; k < hi; k++) sum += logits[k];
    return sum / (hi - lo);
  });
}

/** Whole-clip scoring, as the Python pipeline does it (used by the conformance tests). */
export function scoreClip(wave, yamnet, head) {
  const params = yamnet.params;
  const padded = padWaveform(wave, params);
  const front = new LogMel(params, yamnet.melMatrix);
  const n = patchCount(padded.length, params);
  const patches = [];
  const embeddings = [];
  const logits = [];
  for (let i = 0; i < n; i++) {
    const patch = front.patch(padded, i * params.patch_hop_samples);
    const embedding = yamnet.embed(patch);
    patches.push(patch);
    embeddings.push(embedding);
    logits.push(head.frameLogit(embedding));
  }
  const llr = smooth(logits, head.smoothFrames).map((s) => head.frameLlr(s));
  return { patches, embeddings, logits, llr };
}

/**
 * Live scoring of a 16 kHz stream. `push` takes new samples and returns the frames that became
 * final; `update` gives the engine reading for the time since the previous update.
 */
export class SoundStream {
  constructor(yamnet, head) {
    this.yamnet = yamnet;
    this.head = head;
    this.params = yamnet.params;
    this.front = new LogMel(this.params, yamnet.melMatrix);
    this.need = patchSamples(this.params);
    this.hop = this.params.patch_hop_samples;
    this.buffer = new Float32Array(0);
    this.bufferStart = 0; // absolute index of buffer[0]
    this.nextPatch = 0;
    this.logits = [];
    this.finalised = 0; // frames whose smoothed value is final
    this.pending = []; // final frame LLRs since the last update
    this.computeMs = [];
  }

  /** Add samples; returns the newly final frames as { index, startS, llr }. */
  push(samples) {
    const joined = new Float32Array(this.buffer.length + samples.length);
    joined.set(this.buffer);
    joined.set(samples, this.buffer.length);
    this.buffer = joined;
    while (this.nextPatch * this.hop + this.need <= this.bufferStart + this.buffer.length) {
      const started = performance.now();
      const patch = this.front.patch(this.buffer, this.nextPatch * this.hop - this.bufferStart);
      this.logits.push(this.head.frameLogit(this.yamnet.embed(patch)));
      this.computeMs.push(performance.now() - started);
      this.nextPatch += 1;
    }
    const keepFrom = this.nextPatch * this.hop - this.bufferStart;
    if (keepFrom > 0) {
      this.buffer = this.buffer.slice(keepFrom);
      this.bufferStart += keepFrom;
    }
    return this.finalise(this.logits.length - 1);
  }

  /** At the end of a session the last frame is final too. */
  finish() {
    return this.finalise(this.logits.length);
  }

  finalise(upTo) {
    const out = [];
    const half = Math.floor(this.head.smoothFrames / 2);
    while (this.finalised < upTo) {
      const i = this.finalised;
      const lo = Math.max(i - half, 0);
      const hi = Math.min(i + half + 1, this.logits.length);
      let sum = 0;
      for (let k = lo; k < hi; k++) sum += this.logits[k];
      const llr = this.head.frameLlr(sum / (hi - lo));
      out.push({ index: i, startS: (i * this.hop) / this.params.sample_rate, llr });
      this.pending.push(llr);
      this.finalised += 1;
    }
    return out;
  }

  /** Engine reading for one update: the highest final frame LLR since the last update. */
  update() {
    if (!this.pending.length) return { available: false, llr: 0 };
    const llr = Math.max(...this.pending);
    this.pending = [];
    return { available: true, llr };
  }
}
