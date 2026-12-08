/**
 * YAMNet's log-mel front end in plain JavaScript: the port of `vigilia.third_party.yamnet.features`
 * (software plan W3). It must reproduce TensorFlow's log-mel patches on the reference signals
 * (`tests/reference_cases/sound_web.json.gz`).
 *
 * 16 kHz mono audio; a periodic Hann window of 400 samples (25 ms) every 160 samples (10 ms); a
 * 512-point FFT; magnitudes through TensorFlow's own mel weight matrix (exported with the model, so
 * it is not recomputed here); log(mel + 0.001). A patch is 96 frames (0.96 s) every 48 frames
 * (0.48 s), so patch i is computed from the 15,600 samples starting at i * 7,680.
 */

/** Pad with silence as YAMNet does: at least one patch, then a whole number of patch hops. */
export function padWaveform(wave, params) {
  const minSamples = patchSamples(params);
  const hop = params.patch_hop_samples;
  let n = Math.max(wave.length, minSamples);
  const after = n - minSamples;
  n = minSamples + Math.ceil(after / hop) * hop;
  if (n === wave.length) return wave;
  const out = new Float32Array(n);
  out.set(wave);
  return out;
}

/** Samples one patch needs: (patch frames - 1) * hop + window. */
export function patchSamples(params) {
  return (params.patch_frames - 1) * params.hop_samples + params.window_samples;
}

/** Number of whole patches in a (padded) waveform. */
export function patchCount(length, params) {
  const need = patchSamples(params);
  return length < need ? 0 : 1 + Math.floor((length - need) / params.patch_hop_samples);
}

/** A reusable front end: FFT tables and buffers are made once. */
export class LogMel {
  constructor(params, melMatrix) {
    this.params = params;
    this.mel = melMatrix; // (fft / 2 + 1) x mel bands, row-major
    const n = params.fft_length;
    if ((n & (n - 1)) !== 0) throw new Error("the FFT length must be a power of two");
    this.bins = n / 2 + 1;
    if (melMatrix.length !== this.bins * params.mel_bands) {
      throw new Error("the mel matrix does not match the FFT length");
    }
    this.window = new Float64Array(params.window_samples);
    for (let i = 0; i < this.window.length; i++) {
      this.window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / this.window.length); // periodic
    }
    this.cos = new Float64Array(n / 2);
    this.sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / n);
      this.sin[i] = -Math.sin((2 * Math.PI * i) / n);
    }
    this.bitrev = new Uint32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.bitrev[i] = r;
    }
    this.re = new Float64Array(n);
    this.im = new Float64Array(n);
    this.magnitude = new Float64Array(this.bins);
  }

  /** In-place radix-2 FFT of `re` + i `im`. */
  fft() {
    const { re, im, bitrev } = this;
    const n = re.length;
    for (let i = 0; i < n; i++) {
      const j = bitrev[i];
      if (j > i) {
        let t = re[i];
        re[i] = re[j];
        re[j] = t;
        t = im[i];
        im[i] = im[j];
        im[j] = t;
      }
    }
    for (let size = 2; size <= n; size *= 2) {
      const half = size / 2;
      const step = n / size;
      for (let start = 0; start < n; start += size) {
        for (let k = 0; k < half; k++) {
          const wr = this.cos[k * step];
          const wi = this.sin[k * step];
          const a = start + k;
          const b = a + half;
          const tr = re[b] * wr - im[b] * wi;
          const ti = re[b] * wi + im[b] * wr;
          re[b] = re[a] - tr;
          im[b] = im[a] - ti;
          re[a] += tr;
          im[a] += ti;
        }
      }
    }
  }

  /** Log-mel values of one STFT frame starting at `start` into `out` at `offset`. */
  frame(samples, start, out, offset) {
    const { re, im, window, magnitude, mel, bins } = this;
    const bands = this.params.mel_bands;
    re.fill(0);
    im.fill(0);
    for (let i = 0; i < window.length; i++) re[i] = samples[start + i] * window[i];
    this.fft();
    for (let k = 0; k < bins; k++) magnitude[k] = Math.hypot(re[k], im[k]);
    for (let m = 0; m < bands; m++) {
      let sum = 0;
      for (let k = 0; k < bins; k++) sum += magnitude[k] * mel[k * bands + m];
      out[offset + m] = Math.log(sum + this.params.log_offset);
    }
  }

  /** The log-mel patch (frames x bands, row-major) of the samples starting at `start`. */
  patch(samples, start = 0) {
    const { patch_frames: frames, mel_bands: bands, hop_samples: hop } = this.params;
    if (start + patchSamples(this.params) > samples.length) {
      throw new Error("not enough samples for a patch");
    }
    const out = new Float32Array(frames * bands);
    for (let f = 0; f < frames; f++) this.frame(samples, start + f * hop, out, f * bands);
    return out;
  }
}
