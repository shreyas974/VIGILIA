/**
 * The route expert in the browser (software plan W4): the frozen 5-minute departure model
 * (`vigilia.route`, exported by `vigilia.route.web_export`) scored on distances to the person's
 * own corridor, which stays in this browser's storage. No position leaves the page.
 *
 * Differences from the research pipeline, stated where the app shows the route expert:
 *
 * - A corridor here is the line of one earlier trip the person chose to remember, not a set of
 *   OpenStreetMap road edges from map matching, and distances are to that line.
 * - As in `vigilia.route.corridors.forecast_rows`, a forecast is made every 30 s after a 60 s
 *   warm-up, only with a fix at most 60 s old and only while within d (100 m) of the corridor;
 *   between forecasts, and outside the corridor, the expert is available with no evidence.
 * - LLR = logit(Platt(margin)) - logit(base rate of the validation rows), as in the replays.
 */

const EARTH_RADIUS_M = 6371008.8;
const EPS = 1e-12;

function logit(p) {
  const q = Math.min(Math.max(p, EPS), 1 - EPS);
  return Math.log(q) - Math.log1p(-q);
}

/** Raw margin of LightGBM trees dumped by `Booster.dump_model` ("<=" splits only). */
export function margin(trees, features) {
  let sum = 0;
  for (const tree of trees) {
    let node = tree;
    while (!("leaf_value" in node)) {
      if (node.decision_type !== "<=") throw new Error(`unsupported split ${node.decision_type}`);
      let value = features[node.split_feature];
      if (Number.isNaN(value)) {
        if (node.missing_type === "NaN") {
          node = node.default_left ? node.left_child : node.right_child;
          continue;
        }
        value = 0; // LightGBM treats NaN as zero when the split has no missing direction
      }
      node = value <= node.threshold ? node.left_child : node.right_child;
    }
    sum += node.leaf_value;
  }
  return sum;
}

/** Calibrated log-likelihood ratio of one feature row (features are float32, as in training). */
export function routeLlr(model, row) {
  const z = margin(model.trees, row.map(Math.fround));
  const p = 1 / (1 + Math.exp(-(model.platt.a * z + model.platt.b)));
  return logit(p) - logit(model.prior);
}

const EARTH_M_PER_DEG = 111195;

/** Total length of a polyline in metres (flat approximation, fine at city scale). */
export function routeLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const k = Math.cos((a[0] * Math.PI) / 180);
    total += Math.hypot((b[0] - a[0]) * EARTH_M_PER_DEG, (b[1] - a[1]) * EARTH_M_PER_DEG * k);
  }
  return total;
}

/** Distance in metres from a point to a polyline of [lat, lon] points (local flat projection). */
export function distanceToLine(lat, lon, points) {
  if (!points.length) return Infinity;
  const k = (Math.PI / 180) * EARTH_RADIUS_M;
  const cos = Math.cos((lat * Math.PI) / 180);
  const xy = ([a, b]) => [(b - lon) * k * cos, (a - lat) * k];
  let best = Infinity;
  let [px, py] = xy(points[0]);
  if (points.length === 1) return Math.hypot(px, py);
  for (let i = 1; i < points.length; i++) {
    const [qx, qy] = xy(points[i]);
    const dx = qx - px;
    const dy = qy - py;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.min(Math.max(-(px * dx + py * dy) / len2, 0), 1) : 0;
    best = Math.min(best, Math.hypot(px + t * dx, py + t * dy));
    px = qx;
    py = qy;
  }
  return best;
}

/** Drop points closer than `minMetres` to the last kept one (corridors stay small). */
export function simplify(points, minMetres = 10) {
  const kept = [];
  for (const p of points) {
    if (!kept.length || distanceToLine(p[0], p[1], [kept.at(-1)]) >= minMetres) kept.push(p);
  }
  return kept;
}

/** First index whose time is at or after `value` (times ascending). */
function lowerBound(times, value) {
  let lo = 0;
  let hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * The five model features at time `tau` from fixes (times in seconds, distances in metres), or
 * null when no forecast is made (no recent fix, or outside the corridor). The port of
 * `forecast_rows` for the features the frozen model uses.
 */
export function features(times, distances, tau, model) {
  let now = lowerBound(times, tau + 1e-9) - 1; // last fix at or before tau
  if (now < 0 || tau - times[now] > model.stale_s) return null;
  if (distances[now] > model.d_metres) return null;
  const past = Math.min(lowerBound(times, tau - 120), now);
  const last60 = Math.min(lowerBound(times, tau - 60), now);
  let sum = 0;
  let max = -Infinity;
  for (let i = last60; i <= now; i++) {
    sum += distances[i];
    max = Math.max(max, distances[i]);
  }
  return [
    distances[now],
    sum / (now - last60 + 1),
    max,
    distances[now] - distances[last60],
    distances[now] - distances[past],
  ];
}

/** One trip's route evidence for the engine. */
export class RouteTracker {
  constructor(model, corridor) {
    this.model = model;
    this.corridor = corridor; // { id, name, points } or null
    this.times = [];
    this.distances = [];
    this.points = []; // this trip's own fixes, kept only if the person saves the route
    this.begin = null;
    this.nextForecast = null;
    this.lastForecast = null;
  }

  /** Record a fix (seconds since the session start). */
  addFix(timeS, lat, lon) {
    if (this.times.length && timeS < this.times.at(-1)) return;
    this.points.push([lat, lon]);
    if (this.begin === null) {
      this.begin = timeS;
      this.nextForecast = timeS + this.model.warm_up_s;
    }
    const d = this.corridor ? distanceToLine(lat, lon, this.corridor.points) : Infinity;
    this.times.push(timeS);
    this.distances.push(d);
  }

  /** Engine reading at `timeS`: a forecast when one is due, otherwise no evidence. */
  update(timeS) {
    const fresh = this.times.length > 0 && timeS - this.times.at(-1) <= this.model.stale_s;
    if (!this.corridor || !fresh) return { available: false, llr: 0 };
    let llr = 0;
    while (this.nextForecast !== null && this.nextForecast <= timeS) {
      const row = features(this.times, this.distances, this.nextForecast, this.model);
      if (row) {
        llr = routeLlr(this.model, row);
        this.lastForecast = { timeS: this.nextForecast, distance: row[0], llr };
      }
      this.nextForecast += this.model.forecast_every_s;
    }
    return { available: true, llr };
  }

  /** Distance to the corridor at the last fix, in metres (Infinity without a corridor). */
  lastDistance() {
    return this.distances.length ? this.distances.at(-1) : null;
  }
}

const STORE_KEY = "vigilia-corridors";

/** Corridors saved in this browser only. Storage can be unavailable; callers handle errors. */
export const corridorStore = {
  list(storage = globalThis.localStorage) {
    try {
      const value = JSON.parse(storage.getItem(STORE_KEY) ?? "[]");
      return Array.isArray(value) ? value.filter((c) => Array.isArray(c.points)) : [];
    } catch {
      return [];
    }
  },
  save(name, points, storage = globalThis.localStorage) {
    const kept = simplify(points);
    if (kept.length < 2) throw new Error("the trip is too short to remember as a route");
    const corridors = this.list(storage);
    const entry = { id: `c${Date.now().toString(36)}`, name, createdAt: new Date().toISOString(), points: kept };
    storage.setItem(STORE_KEY, JSON.stringify([...corridors, entry]));
    return entry;
  },
  remove(id, storage = globalThis.localStorage) {
    storage.setItem(STORE_KEY, JSON.stringify(this.list(storage).filter((c) => c.id !== id)));
  },
};
