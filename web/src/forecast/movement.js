/**
 * Still, walking or running, from the phone's motion sensor. The browser port of
 * `vigilia.forecast.movement`: readings go on a 20 Hz grid, five seconds at a time, and only the
 * size of the acceleration is used, so it does not matter how the phone lies in a pocket.
 * Nothing is stored or sent. A laptop has no such sensor; the signal is then simply off.
 */

const RATE = 20;
const WINDOW = 100; // five seconds
const GRAVITY = 9.80665;
const MAX_GAP_S = 0.5;
const FIRST_READING_MS = 1500;
const QUANTILES = [0.02, 0.1, 0.9, 0.98];
const LOW_G = 0.5; // nearly weightless between running steps
const HIGH_G = 1.8; // a hard landing
const BANDS = [[3, 8], [8, 12], [12, 17], [17, 30], [30, 50]]; // multiples of 0.2 Hz
const WAVES = Array.from({ length: WINDOW }, (_, i) => (2 * Math.PI * i) / WINDOW);
const COS = WAVES.map(Math.cos);
const SIN = WAVES.map(Math.sin);

/** Quantile with straight lines between neighbours, as numpy does it. */
function quantile(sorted, q) {
  const at = q * (sorted.length - 1);
  const below = Math.floor(at);
  return sorted[below] + (at - below) * ((sorted[below + 1] ?? sorted[below]) - sorted[below]);
}

/** The strength of the wave that fits `k` times into the window. */
function strengthOf(c, k) {
  let re = 0;
  let im = 0;
  for (let i = 0; i < WINDOW; i++) {
    re += c[i] * COS[(k * i) % WINDOW];
    im -= c[i] * SIN[(k * i) % WINDOW];
  }
  return re * re + im * im;
}

/** 17 numbers for 100 sizes of acceleration, in g (`FEATURES` in the Python module). */
export function features(g) {
  const n = g.length;
  const mean = g.reduce((a, b) => a + b, 0) / n;
  const c = g.map((v) => v - mean);
  const power = c.reduce((a, b) => a + b * b, 0);
  const sd = Math.sqrt(power / n);
  let change = 0;
  for (let i = 1; i < n; i++) change += Math.abs(g[i] - g[i - 1]);
  change /= n - 1;
  let strength = -Infinity;
  let period = 0;
  for (let lag = 5; lag <= 30; lag++) {
    let overlap = 0;
    for (let i = lag; i < n; i++) overlap += c[i - lag] * c[i];
    const r = ((overlap / Math.max(power, 1e-9)) * n) / (n - lag);
    if (r > strength) [strength, period] = [r, lag / RATE];
  }
  const moving = sd > 0.02; // below this the rhythm is sensor noise
  const waves = Array.from({ length: WINDOW / 2 + 1 }, (_, k) => strengthOf(c, k));
  const total = waves.reduce((a, b) => a + b, 0) + 1e-9;
  const sorted = [...g].sort((a, b) => a - b);
  return [
    Math.log(0.01 + sd),
    Math.log(0.01 + change),
    Math.max(...c),
    -Math.min(...c),
    moving ? Math.min(Math.max(strength, 0), 1) : 0,
    moving ? period : 0,
    ...QUANTILES.map((q) => quantile(sorted, q)),
    g.filter((v) => v < LOW_G).length / n,
    g.filter((v) => v > HIGH_G).length / n,
    ...BANDS.map(([a, b]) => waves.slice(a, b).reduce((sum, v) => sum + v, 0) / total),
  ];
}

/** P(still), P(walking), P(running). */
export function probabilities(x, model) {
  const z = x.map((v, i) => (v - model.mean[i]) / model.scale[i]);
  const logits = model.coef.map((row, k) => row.reduce((sum, w, i) => sum + w * z[i], model.intercept[k]));
  const top = Math.max(...logits);
  const p = logits.map((v) => Math.exp(v - top));
  const total = p.reduce((a, b) => a + b, 0);
  return p.map((v) => v / total);
}

/** The last five seconds of readings [seconds, g] on the 20 Hz grid, or null when some are missing. */
export function lastWindow(readings, endS) {
  const startS = endS - WINDOW / RATE;
  const out = [];
  let i = 0;
  for (let k = 0; k < WINDOW; k++) {
    const t = startS + k / RATE;
    while (i + 1 < readings.length && readings[i + 1][0] < t) i++;
    const a = readings[i];
    const b = readings[i + 1];
    if (!a || !b || a[0] > t || b[0] - a[0] > MAX_GAP_S) return null;
    out.push(a[1] + ((b[1] - a[1]) * (t - a[0])) / Math.max(b[0] - a[0], 1e-9));
  }
  return out;
}

export class MotionSensor {
  constructor(model, target = globalThis) {
    this.model = model;
    this.target = target;
    this.readings = [];
  }

  /**
   * iPhones ask the person first, and only straight after a tap: call this at the very start of
   * the click, before anything is awaited. Other browsers answer at once.
   */
  static ask(target = globalThis) {
    const request = target.DeviceMotionEvent?.requestPermission;
    if (!target.DeviceMotionEvent) return Promise.resolve(false);
    if (!request) return Promise.resolve(true);
    return request.call(target.DeviceMotionEvent).then((answer) => answer === "granted", () => false);
  }

  /** Resolves to whether this device really sends motion readings. */
  start() {
    return new Promise((resolve) => {
      const wait = setTimeout(() => resolve(false), FIRST_READING_MS);
      this.listener = (event) => {
        const a = event.accelerationIncludingGravity;
        if (!a || a.x === null || a.y === null || a.z === null) return;
        const t = event.timeStamp / 1000;
        this.readings.push([t, Math.hypot(a.x, a.y, a.z) / GRAVITY]);
        while (this.readings[0][0] < t - 12) this.readings.shift();
        clearTimeout(wait);
        resolve(true);
      };
      this.target.addEventListener("devicemotion", this.listener);
    });
  }

  /** { available, still, walking, running } for the last five seconds. */
  update() {
    const last = this.readings.at(-1);
    const now = (this.target.performance ?? performance).now() / 1000;
    const window = last && now - last[0] <= 2 ? lastWindow(this.readings, last[0]) : null;
    if (!window) return { available: false, still: 0, walking: 0, running: 0 };
    const [still, walking, running] = probabilities(features(window), this.model);
    return { available: true, still, walking, running };
  }

  stop() {
    if (this.listener) this.target.removeEventListener("devicemotion", this.listener);
    this.readings = [];
  }
}
