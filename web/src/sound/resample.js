/**
 * Resampling to 16 kHz for browsers that cannot open a 16 kHz audio context on the microphone
 * (Firefox). A windowed-sinc interpolator with a Kaiser window and its cut-off at 0.95 of the
 * output Nyquist frequency, in the spirit of SciPy's `resample_poly`, which the Python pipeline
 * uses (`vigilia.sound.audio.to_model_rate`); it is not bit-identical to it.
 *
 * Streaming: `push` takes input chunks of any size and returns the output samples it can now
 * produce, keeping just enough history for the filter.
 */

const HALF_TAPS = 16; // zero crossings of the output-rate sinc on each side
const BETA = 8.6;

function besselI0(x) {
  let sum = 1;
  let term = 1;
  for (let k = 1; k < 50; k++) {
    term *= (x / (2 * k)) ** 2;
    sum += term;
    if (term < 1e-12 * sum) break;
  }
  return sum;
}

export class Resampler {
  constructor(inputRate, outputRate = 16000) {
    if (!(inputRate > 0 && outputRate > 0)) throw new Error("invalid sample rates");
    this.ratio = inputRate / outputRate;
    this.cutoff = (0.95 * Math.min(1, outputRate / inputRate)) / 2; // cycles per input sample
    this.radius = Math.ceil(HALF_TAPS / (2 * this.cutoff)); // input samples on each side
    this.norm = besselI0(BETA);
    this.history = new Float64Array(0);
    this.historyStart = 0; // absolute input index of history[0]
    this.next = 0; // next output index
  }

  kernel(x) {
    const u = x / this.radius;
    if (Math.abs(u) >= 1) return 0;
    const w = besselI0(BETA * Math.sqrt(1 - u * u)) / this.norm;
    const arg = 2 * this.cutoff * x;
    const sinc = arg === 0 ? 1 : Math.sin(Math.PI * arg) / (Math.PI * arg);
    return 2 * this.cutoff * sinc * w;
  }

  push(chunk) {
    const joined = new Float64Array(this.history.length + chunk.length);
    joined.set(this.history);
    joined.set(chunk, this.history.length);
    this.history = joined;
    const end = this.historyStart + joined.length; // absolute index after the last sample
    const out = [];
    for (;;) {
      const centre = this.next * this.ratio;
      if (Math.floor(centre) + this.radius >= end) break;
      let sum = 0;
      const lo = Math.max(Math.ceil(centre - this.radius), 0);
      const hi = Math.floor(centre + this.radius);
      for (let k = lo; k <= hi; k++) {
        const i = k - this.historyStart;
        if (i >= 0) sum += joined[i] * this.kernel(centre - k);
      }
      out.push(sum);
      this.next += 1;
    }
    const keepFrom = Math.max(Math.floor(this.next * this.ratio) - this.radius - 1 - this.historyStart, 0);
    if (keepFrom > 0) {
      this.history = this.history.slice(keepFrom);
      this.historyStart += keepFrom;
    }
    return Float32Array.from(out);
  }
}
