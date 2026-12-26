/**
 * The early forecast (v2, exploratory): how much more likely than on a quiet walk a critical moment
 * is, now or within the next 1, 5 and 10 minutes, from five signals and how long each has lasted.
 * The browser port of `vigilia.forecast.model`; it must reproduce its reference cases
 * (`tests/reference_cases/forecast.json.gz`) within 1e-9.
 *
 * - Every signal becomes numbers between 0 ("nothing unusual") and a cap. Each is remembered over
 *   15 seconds, one minute and four minutes. The forecast is a weighted sum of these memories.
 * - No weight is below zero: a stronger sign never lowers the forecast.
 * - A signal that is not there adds exactly zero and widens the band.
 * - Darkness moves the starting point by a small, measured ratio. Rain is shown but not counted.
 *
 * It decides one thing only: whether VIGILIA asks "Are you okay?". Stronger levels stay with the
 * engine and its guard, so a forecast can never alert anyone.
 */

const STEP_S = 5;
const STANDING = 0.35; // metres per second
const VEHICLE = 4.5;
const SOUND_CAP = 5;
const ROUTE_CAP = 2;
const STOP_AFTER = 12; // updates: standing for a minute
const STEADY_SD = 0.5;
const ASK = 1; // the 5-minute horizon decides

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/** The settings the Python side writes (`web/models/forecast_v2.json`). */
export function forecastFromJson(json) {
  if (json.version !== 2 || !json.weights?.length) throw new Error("the forecast settings are not version 2");
  const columns = json.inputs.length * json.memory_s.length;
  if (json.weights.some((row) => row.length !== columns || row.some((w) => !(w >= 0)))) {
    throw new Error("a forecast weight is missing or below zero");
  }
  return Object.freeze({
    signals: Object.freeze([...json.signals]),
    horizonsS: Object.freeze([...json.horizons_s]),
    keep: json.memory_s.map((s) => Math.exp(-STEP_S / s)),
    owner: json.inputs.map(([, signal]) => signal),
    names: json.inputs.map(([name]) => name),
    weights: json.weights,
    hidden: json.hidden_spread,
    darkRatio: json.dark_ratio,
    thresholds: json.thresholds,
    movement: json.movement,
  });
}

/** One name for a set of signals, in the model's own order. */
export const setName = (model, available) => model.signals.filter((s) => available.includes(s)).join("+");

export class Forecast {
  constructor(model) {
    this.model = model;
    this.reset();
  }

  /** Forget everything: at the start, and when the person says they are okay. */
  reset() {
    this.memory = this.model.names.map(() => this.model.keep.map(() => 0));
    this.standing = 0;
    this.fast = [0, 0];
  }

  /**
   * One update. `reading` is { sound, running, speed, route } with null for a signal that is not
   * there; `dark` is whether the sun is down. Returns the forecast, or null without the microphone.
   */
  update(reading, dark = false) {
    const { model } = this;
    const available = [
      reading.sound !== null && "sound",
      reading.running !== null && "movement",
      reading.speed !== null && "location",
      reading.speed !== null && reading.route !== null && "route",
    ].filter(Boolean);

    this.standing = reading.speed !== null && reading.speed < STANDING ? this.standing + 1 : 0;
    const fast = reading.speed === null ? 0 : clamp((reading.speed - VEHICLE) / 3, 0, 1);
    const x = {
      sound: clamp(reading.sound ?? 0, 0, SOUND_CAP),
      hurry: clamp(((reading.running ?? 0) - 0.5) * 2, 0, 1),
      stop: this.standing >= STOP_AFTER ? 1 : 0,
      vehicle: Math.min(fast, ...this.fast),
      route: clamp(reading.route ?? 0, 0, ROUTE_CAP),
    };
    this.fast = [fast, this.fast[0]];
    this.memory = this.memory.map((row, i) => row.map((v, j) => v * model.keep[j] + x[model.names[i]] * (1 - model.keep[j])));
    if (!available.includes("sound")) return null;

    const night = dark ? Math.log(model.darkRatio) : 0;
    const shares = model.weights.map((weights) => {
      const share = Object.fromEntries(model.names.map((n) => [n, 0]));
      this.memory.forEach((row, i) => {
        if (!available.includes(model.owner[i])) return;
        row.forEach((v, j) => (share[model.names[i]] += weights[i * row.length + j] * v));
      });
      return share;
    });
    // A critical moment within ten minutes is at least as likely as one within five.
    const scores = [];
    let highest = -Infinity;
    shares.forEach((share, h) => {
      const base = Math.log(model.horizonsS[h] / model.horizonsS[ASK]);
      const raw = Object.values(share).reduce((a, b) => a + b, 0);
      highest = Math.max(highest, raw + base);
      scores.push(highest - base + night);
    });
    const halfWidth = model.horizonsS.map((_, h) => {
      let variance = STEADY_SD ** 2;
      for (const s of model.signals) if (!available.includes(s)) variance += model.hidden[s][h] ** 2;
      return Math.sqrt(variance);
    });
    const threshold = model.thresholds[setName(model, available)];
    return {
      available,
      inputs: x,
      scores,
      halfWidth,
      shares: { ...shares[ASK], dark: night },
      threshold,
      ask: threshold !== undefined && scores[ASK] >= threshold,
    };
  }
}

/** Log-odds above a quiet walk as "how many times as likely". */
export const times = (score) => Math.exp(score);
