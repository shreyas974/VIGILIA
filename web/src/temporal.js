/**
 * Temporal processing for sensor streams in the browser: the port of `vigilia.temporal` (clean,
 * resample onto a common clock, filters, windows and scaling). It must reproduce
 * `tests/reference_cases/temporal.json` within 1e-9 (protocol v1.3, section 11).
 *
 * Times are integer nanoseconds counted from the session start, held as ordinary numbers: they
 * must be safe integers (about 104 days), which every function checks. Readings are a list of rows,
 * one per timestamp, each a list of channel values; a plain list of numbers is one channel.
 * Missing values are NaN.
 */

export const NS_PER_S = 1_000_000_000;
export const COMMON_PERIOD_NS = 50_000_000; // 20 Hz, the nominal rate of the slowest streams
export const MAX_INTERP_GAP_NS = 200_000_000; // four 20 Hz periods; chosen from measured WISDM gaps
export const MAD_TO_SIGMA = 1.4826; // median absolute deviation to a normal standard deviation
const NOISE_EPS = 1e3 * Number.EPSILON; // a thousand machine epsilons relative to the size

function asMatrix(values) {
  return values.map((row) => (Array.isArray(row) ? row.map(Number) : [Number(row)]));
}

function checkTimes(times) {
  for (const t of times) {
    if (!Number.isSafeInteger(t)) throw new Error("times must be safe integers (nanoseconds)");
  }
}

function floorDiv(a, b) {
  return Math.floor(a / b); // exact for safe integers
}

/** First index whose time is at or after `value` (times sorted ascending). */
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
 * Drop non-finite readings, sort by time and merge readings that share a timestamp (by mean).
 * `outOfOrder` counts the places where the input's time went backwards.
 */
export function clean(times, values) {
  checkTimes(times);
  const x = asMatrix(values);
  if (times.length !== x.length) throw new Error("need one timestamp per row of readings");
  let outOfOrder = 0;
  for (let i = 1; i < times.length; i++) if (times[i] < times[i - 1]) outOfOrder++;
  const kept = [];
  for (let i = 0; i < times.length; i++) {
    if (x[i].every(Number.isFinite)) kept.push(i);
  }
  kept.sort((a, b) => times[a] - times[b]); // stable
  const outTimes = [];
  const outValues = [];
  for (let k = 0; k < kept.length; ) {
    const t = times[kept[k]];
    const sums = [...x[kept[k]]];
    let count = 1;
    for (k++; k < kept.length && times[kept[k]] === t; k++, count++) {
      x[kept[k]].forEach((v, c) => (sums[c] += v));
    }
    outTimes.push(t);
    outValues.push(count === 1 ? sums : sums.map((s) => s / count));
  }
  return {
    times: outTimes,
    values: outValues,
    report: {
      readingsIn: times.length,
      readingsOut: outTimes.length,
      nonFiniteDropped: times.length - kept.length,
      outOfOrder,
      duplicatesMerged: kept.length - outTimes.length,
    },
  };
}

/** Absolute grid points: every multiple of `periodNs` from `startNs` to `endNs`. */
export function grid(startNs, endNs, periodNs = COMMON_PERIOD_NS) {
  if (!(periodNs > 0)) throw new Error("periodNs must be positive");
  const first = -floorDiv(-startNs, periodNs) * periodNs; // ceiling division
  const last = floorDiv(endNs, periodNs) * periodNs;
  const out = [];
  for (let t = first; t <= last; t += periodNs) out.push(t);
  return out;
}

/**
 * Readings on the absolute grid; NaN where the neighbours are too far apart or absent. `times`
 * must be strictly increasing (use `clean` first). A grid point that coincides with a reading
 * takes its value exactly.
 */
export function resample(
  times,
  values,
  { periodNs = COMMON_PERIOD_NS, maxInterpGapNs = MAX_INTERP_GAP_NS, startNs, endNs } = {},
) {
  if (!(maxInterpGapNs > 0)) throw new Error("maxInterpGapNs must be positive");
  checkTimes(times);
  const x = asMatrix(values);
  for (let i = 1; i < times.length; i++) {
    if (times[i] <= times[i - 1]) {
      throw new Error("times must be strictly increasing; call clean() first");
    }
  }
  const channels = x.length ? x[0].length : 0;
  if (times.length === 0) {
    if (startNs === undefined || endNs === undefined) return { times: [], values: [] };
    const g = grid(startNs, endNs, periodNs);
    return { times: g, values: g.map(() => new Array(channels).fill(NaN)) };
  }
  const g = grid(startNs ?? times[0], endNs ?? times[times.length - 1], periodNs);
  const out = g.map((point) => {
    const right = lowerBound(times, point);
    if (right < times.length && times[right] === point) return [...x[right]];
    const left = right - 1;
    if (left >= 0 && right < times.length) {
      const span = times[right] - times[left];
      if (span <= maxInterpGapNs) {
        const weight = (point - times[left]) / span;
        return x[left].map((v, c) => v + weight * (x[right][c] - v));
      }
    }
    return new Array(channels).fill(NaN);
  });
  return { times: g, values: out };
}

/** Share of grid points with every channel present. */
export function coverage(values) {
  if (values.length === 0) return 0;
  return values.filter((row) => row.every(Number.isFinite)).length / values.length;
}

function median(sorted) {
  const n = sorted.length;
  if (n === 0) return NaN;
  const mid = n >> 1;
  return n % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Present values of one channel in the centred window around `row` (ends hold fewer). */
function windowValues(x, row, channel, half) {
  const out = [];
  for (let i = Math.max(0, row - half); i <= Math.min(x.length - 1, row + half); i++) {
    if (Number.isFinite(x[i][channel])) out.push(x[i][channel]);
  }
  return out.sort((a, b) => a - b);
}

function checkLength(length) {
  if (!Number.isInteger(length) || length < 1 || length % 2 === 0) {
    throw new Error("window length must be a positive odd number");
  }
}

/** Running median over a centred window of `length` points; missing points stay missing. */
export function medianFilter(values, length) {
  checkLength(length);
  const x = asMatrix(values);
  const half = length >> 1;
  return x.map((row, i) =>
    row.map((v, c) => (Number.isFinite(v) ? median(windowValues(x, i, c, half)) : NaN)),
  );
}

/**
 * Replace outliers with the window median: a point more than `nSigmas` robust standard deviations
 * (1.4826 times the window's median absolute deviation) from the window median. Returns the
 * filtered readings and a matching mask of replaced points.
 */
export function hampel(values, length, nSigmas = 3) {
  checkLength(length);
  if (!(nSigmas > 0)) throw new Error("nSigmas must be positive");
  const x = asMatrix(values);
  const half = length >> 1;
  const filtered = [];
  const replaced = [];
  x.forEach((row, i) => {
    const outRow = [];
    const maskRow = [];
    row.forEach((v, c) => {
      const window = windowValues(x, i, c, half);
      const m = median(window);
      const mad = median(window.map((w) => Math.abs(w - m)).sort((a, b) => a - b));
      const outlier = Number.isFinite(v) && Math.abs(v - m) > nSigmas * MAD_TO_SIGMA * mad;
      outRow.push(outlier ? m : v);
      maskRow.push(outlier);
    });
    filtered.push(outRow);
    replaced.push(maskRow);
  });
  return { values: filtered, replaced };
}

/** Length, hop and minimum coverage of one family of windows. */
export function windowSpec(lengthNs, hopNs, minCoverage = 0.8) {
  if (!(lengthNs > 0) || !(hopNs > 0)) throw new Error("length and hop must be positive");
  if (!(minCoverage >= 0 && minCoverage <= 1)) {
    throw new Error("minCoverage must be between 0 and 1");
  }
  return Object.freeze({ lengthNs, hopNs, minCoverage });
}

// The plan's three window lengths. Hops of 5 s match the engine's update interval; the 2 s window
// hops every second to catch short events.
export const DEFAULT_WINDOWS = Object.freeze({
  "2s": windowSpec(2 * NS_PER_S, 1 * NS_PER_S),
  "10s": windowSpec(10 * NS_PER_S, 5 * NS_PER_S),
  "60s": windowSpec(60 * NS_PER_S, 5 * NS_PER_S),
});

/**
 * Every window that lies wholly inside the grid's span. A window covers [end - length, end) and
 * ends at a multiple of its hop; its coverage is the share of its expected grid points present in
 * every channel, and windows below the minimum are marked unusable rather than dropped.
 */
export function windows(gridTimes, values, spec, periodNs = COMMON_PERIOD_NS) {
  checkTimes(gridTimes);
  const x = asMatrix(values);
  if (gridTimes.length === 0) return [];
  const present = x.map((row) => row.every(Number.isFinite));
  const expected = floorDiv(spec.lengthNs, periodNs);
  const firstEnd = -floorDiv(-(gridTimes[0] + spec.lengthNs), spec.hopNs) * spec.hopNs;
  const lastEnd = floorDiv(gridTimes[gridTimes.length - 1] + periodNs, spec.hopNs) * spec.hopNs;
  const result = [];
  for (let end = firstEnd; end <= lastEnd; end += spec.hopNs) {
    const startRow = lowerBound(gridTimes, end - spec.lengthNs);
    const stopRow = lowerBound(gridTimes, end);
    let count = 0;
    for (let i = startRow; i < stopRow; i++) if (present[i]) count++;
    const share = expected ? count / expected : 0;
    result.push({ endNs: end, startRow, stopRow, coverage: share, usable: share >= spec.minCoverage });
  }
  return result;
}

/**
 * Per-channel standardisation fitted on training rows only; missing points are ignored per
 * channel. A channel with no spread beyond floating-point noise for its size, or with no readings,
 * gets scale 1 so that transforming it is safe.
 */
export function fitScaler(values, { split, fittedOn }) {
  if (split !== "train") {
    throw new Error(`scalers are fitted on training data only, not "${split}"`);
  }
  const x = asMatrix(values);
  if (x.length === 0) throw new Error("cannot fit a scaler on no rows");
  const mean = [];
  const scale = [];
  for (let c = 0; c < x[0].length; c++) {
    const column = x.map((row) => row[c]).filter(Number.isFinite);
    const m = column.length ? column.reduce((a, b) => a + b, 0) / column.length : NaN;
    const sd = column.length
      ? Math.sqrt(column.reduce((a, v) => a + (v - m) ** 2, 0) / column.length)
      : NaN;
    const centre = Number.isFinite(m) ? m : 0;
    const noise = NOISE_EPS * Math.max(1, Math.abs(centre));
    mean.push(centre);
    scale.push(Number.isFinite(sd) && sd > noise ? sd : 1);
  }
  return Object.freeze({ mean, scale, rows: x.length, fittedOn });
}

/** A scaler saved by the Python side (`StandardScaler.to_json`). */
export function scalerFromJson(json) {
  return Object.freeze({
    mean: json.mean.map(Number),
    scale: json.scale.map(Number),
    rows: Number(json.rows),
    fittedOn: String(json.fitted_on),
  });
}

/** Standardise readings with the fitted numbers; missing points stay missing. */
export function transform(scaler, values) {
  const x = asMatrix(values);
  return x.map((row) => {
    if (row.length !== scaler.mean.length) {
      throw new Error(`expected ${scaler.mean.length} channels, got ${row.length}`);
    }
    return row.map((v, c) => (v - scaler.mean[c]) / scaler.scale[c]);
  });
}
