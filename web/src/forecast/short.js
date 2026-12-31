/**
 * Short forecasts of measurable events, 10, 30 and 60 seconds ahead: coming to a standstill, still
 * standing, and leaving the usual route. The browser port of `vigilia.forecast.short`; it must give
 * the same numbers as `tests/reference_cases/short_forecast.json`.
 *
 * They were learned from positions people really recorded (GeoLife, mostly Beijing) and checked on
 * people the models never saw. None of them is a forecast of danger, and they never ask, alert or
 * decide anything: the page only shows them. Positions stay in the page.
 */

const M_PER_DEG = 111195;
const KEEP_S = 420; // the features look back five minutes at most
const PRECISE_M = 50;
const MOMENTS_S = 60; // before that there is too little to go on
const STALE_S = 20;

/** Value at `at` on the line through the points (as numpy.interp: flat beyond both ends). */
function interp(at, xs, ys, last) {
  if (at <= xs[0]) return ys[0];
  if (at >= xs[last]) return ys[last];
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= at) lo = mid;
    else hi = mid;
  }
  return ys[lo] + ((at - xs[lo]) * (ys[hi] - ys[lo])) / (xs[hi] - xs[lo]);
}

function pace({ t, x, y }, at, lag, last) {
  const dx = interp(at, t, x, last) - interp(at - lag, t, x, last);
  const dy = interp(at, t, y, last) - interp(at - lag, t, y, last);
  return Math.hypot(dx, dy) / lag;
}

/** The seven numbers about pace at the newest position, or null before a minute of positions. */
export function paceFeatures(path, model) {
  const last = path.t.length - 1;
  const at = path.t[last];
  if (last < 1 || at - path.t[0] < MOMENTS_S) return null;
  const [v15, v30, v60] = [15, 30, 60].map((lag) => pace(path, at, lag, last));
  const v120 = pace(path, at, Math.min(120, at - path.t[0]), last);
  const oldest = Math.max(path.t[0] + model.lag_s, at - model.seen_s) - 1e-9;
  const still = v15 < model.standing;
  let same = 0;
  for (let u = at; u > oldest && pace(path, u, model.lag_s, last) < model.standing === still; u -= 5) same += 1;
  const lasted = Math.log1p(5 * same);
  return [
    Math.log1p(v15), Math.log1p(v30), Math.log1p(v60), Math.log1p(v120), Math.max(v60 - v15, 0),
    still ? lasted : 0, still ? 0 : lasted,
  ];
}

/** The seven numbers about the usual route, or null away from it. `path.d` holds the distances. */
export function routeFeatures(path, model) {
  const f = paceFeatures(path, model);
  const last = path.t.length - 1;
  const here = path.d[last];
  if (!f || !(here <= model.corridor_m)) return null;
  const change = (lag) => Math.min(Math.max((here - interp(path.t[last] - lag, path.t, path.d, last)) / 50, -2), 2);
  return [Math.log1p(here), here / model.corridor_m, Math.max(here - 50, 0) / 50, change(30), change(60), f[0], f[2]];
}

/** The calibrated chance for one horizon. */
export function chance(fitted, f) {
  let z = fitted.bias;
  if (fitted.trees) {
    let sum = 0;
    for (let node of fitted.trees) {
      while (Array.isArray(node)) node = f[node[0]] <= node[1] ? node[2] : node[3];
      sum += node;
    }
    z += fitted.slope * sum;
  } else {
    fitted.weights.forEach((w, i) => (z += w * f[i]));
  }
  return 1 / (1 + Math.exp(-z));
}

/** The settings the Python side writes (`web/models/short_forecast_v1.json`). */
export function shortFromJson(json) {
  if (json.version !== 1 || !["stop", "stay", "leave"].every((k) => json.tasks?.[k])) {
    throw new Error("the short forecast settings are not version 1");
  }
  return Object.freeze(json);
}

/** Follows one walk. `distance(lat, lon)` gives metres to the usual route, or null without one. */
export class ShortForecast {
  constructor(model, distance = null) {
    this.model = model;
    this.distance = distance;
    this.clear();
  }

  clear(gap = false) {
    this.path = { t: [], x: [], y: [], d: [] };
    this.origin = null;
    this.gap = gap; // started again after a silence of the GPS, not at the start of the walk
  }

  add({ timeS, lat, lon, accuracy }) {
    const { t } = this.path;
    if (accuracy > PRECISE_M || (t.length && timeS <= t.at(-1))) return;
    if (t.length && timeS - t.at(-1) > this.model.max_gap_s) this.clear(true); // as in training
    this.origin ??= [lat, lon, Math.cos((lat * Math.PI) / 180)];
    const [lat0, lon0, narrow] = this.origin;
    const to = this.path;
    to.t.push(timeS);
    to.x.push((lon - lon0) * M_PER_DEG * narrow);
    to.y.push((lat - lat0) * M_PER_DEG);
    to.d.push(this.distance ? this.distance(lat, lon) : Infinity);
    while (to.t.length && to.t[0] < timeS - KEEP_S) for (const row of [to.t, to.x, to.y, to.d]) row.shift();
  }

  /**
   * What is likely next, or a reason why nothing can be said:
   * { available, still, events: [{ task, chances: [{ horizonS, p, base, checked }] }] }.
   */
  update(timeS) {
    const { t } = this.path;
    if (!t.length || timeS - t.at(-1) > STALE_S) return { available: false, reason: "no-position" };
    const f = paceFeatures(this.path, this.model);
    if (!f) return { available: false, reason: this.gap ? "gap" : "warming-up" }; // "gap": the minute started again
    const still = f[5] > 0;
    const events = [this.event(still ? "stay" : "stop", f)];
    const r = this.distance && routeFeatures(this.path, this.model);
    if (r) events.push(this.event("leave", r));
    return { available: true, still, events };
  }

  event(task, f) {
    const { horizons } = this.model.tasks[task];
    return {
      task,
      chances: this.model.horizons_s.map((h) => {
        const fitted = horizons[h];
        return { horizonS: h, p: chance(fitted, f), base: fitted.base_rate, checked: fitted.skill };
      }),
    };
  }
}
