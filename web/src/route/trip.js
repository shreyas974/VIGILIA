/**
 * Your own trip on the city map: the places your phone reports while you move, split into legs by the way you
 * travel (walk, bus, metro, car or auto). You choose the way; the page never guesses it and never decides anything
 * from it. The trip lives only in this page's memory: it is not stored, not sent, and gone when the page closes.
 */

export const MODES = Object.freeze({ walk: "Walking", bus: "Bus", metro: "Metro", car: "Car or auto" });
export const MODE_COLOURS = Object.freeze({ walk: "#2f5d4a", bus: "#b5651d", metro: "#6b3fa0", car: "#2a5f8f" });

const MAX_ACCURACY_M = 60; // a rougher reading is not drawn
const MIN_STEP_M = 4; // smaller moves are the reading wobbling, not you moving
const MAX_SPEED_MPS = 50; // a faster jump between two readings is a bad reading (180 km/h)

/** Metres between two {lat, lon}, on a sphere. */
export function distanceM(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function newTrip() {
  return { legs: [], last: null, startedAt: null };
}

/**
 * Add one reading ({lat, lon, accuracy, at, speed?, heading?}) travelled by `mode`. Returns why a reading was left
 * out ("rough", "still", "jump"), or "" when it was added. A change of mode starts a new leg at the last point, so the
 * line stays joined.
 */
export function addFix(trip, fix, mode) {
  if (!MODES[mode]) throw new Error(`unknown way of travel: ${mode}`);
  if (!(fix.accuracy <= MAX_ACCURACY_M)) return "rough";
  const last = trip.last;
  if (last) {
    const step = distanceM(last, fix);
    const seconds = Math.max(0.001, (fix.at - last.at) / 1000);
    if (step / seconds > MAX_SPEED_MPS) return "jump";
    if (step < MIN_STEP_M && trip.legs.at(-1)?.mode === mode) {
      trip.last = { ...last, at: fix.at, heading: fix.heading ?? last.heading, speed: fix.speed ?? 0 };
      return "still";
    }
  } else trip.startedAt = fix.at;
  let leg = trip.legs.at(-1);
  if (!leg || leg.mode !== mode) {
    leg = { mode, points: last ? [last] : [], metres: 0 };
    trip.legs.push(leg);
  }
  const point = { lat: fix.lat, lon: fix.lon, at: fix.at, heading: fix.heading ?? null, speed: fix.speed ?? null };
  if (last) leg.metres += distanceM(last, point);
  leg.points.push(point);
  trip.last = point;
  return "";
}

/** Metres by way of travel, the whole length, the time taken and the latest speed (m/s, or null). */
export function summary(trip) {
  const byMode = {};
  for (const leg of trip.legs) byMode[leg.mode] = (byMode[leg.mode] ?? 0) + leg.metres;
  const metres = Object.values(byMode).reduce((a, b) => a + b, 0);
  const seconds = trip.last && trip.startedAt != null ? Math.round((trip.last.at - trip.startedAt) / 1000) : 0;
  return { byMode, metres, seconds, speed: trip.last?.speed ?? null };
}

/** The trip as map data: one line per leg (property `mode`) and the latest point (property `now`). */
export function tripFeatures(trip, mode) {
  const features = trip.legs
    .filter((leg) => leg.points.length > 1)
    .map((leg) => ({ type: "Feature", geometry: { type: "LineString", coordinates: leg.points.map((p) => [p.lon, p.lat]) }, properties: { mode: leg.mode } }));
  if (trip.last) features.push({ type: "Feature", geometry: { type: "Point", coordinates: [trip.last.lon, trip.last.lat] }, properties: { now: 1, mode, heading: trip.last.heading ?? 0 } });
  return { type: "FeatureCollection", features };
}

/** "12 min", "1 h 05 min". */
export function formatDuration(seconds) {
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}
