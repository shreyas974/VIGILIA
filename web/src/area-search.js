/**
 * The Bengaluru districts' named places (`/models/bengaluru_areas.json`, built by
 * `vigilia.data.bengaluru` from OpenStreetMap) and an offline search over them, in English or
 * Kannada, forgiving small typos. Used by "set where I am" (./ui/area-picker.js).
 */

let cache = null;

async function fetchAreasOnce() {
  const r = await fetch("/models/bengaluru_areas.json?v=districts-1", { credentials: "same-origin" });
  if (!r.ok) throw new Error("The list of areas is not available on this copy of VIGILIA.");
  return r.json();
}

/** The area list, loaded once per page (shared in-flight promise, auto-retried once, never caches failures). */
export function loadAreas() {
  cache ??= fetchAreasOnce()
    .catch(() => fetchAreasOnce())
    .catch((error) => {
      cache = null;
      throw error;
    });
  return cache;
}

/** Reset the cached area list (used by tests). */
export function resetAreasCache() {
  cache = null;
}

const KIND_ORDER = ["city", "town", "suburb", "quarter", "neighbourhood", "village", "hamlet", "locality"];
const norm = (text) => (text ?? "").toLowerCase().normalize("NFC").replace(/[^a-z0-9\u0c80-\u0cff]/g, "");

/** Edit distance, giving up once it exceeds `max`. */
function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, row[j]);
    }
    if (best > max) return max + 1;
    previous = row;
  }
  return previous[b.length];
}

/** The best matches for what was typed: exact, then starts-with, then contains, then near-misses. */
export function searchAreas(data, query, limit = 8) {
  const q = norm(query);
  if (q.length < 2) return [];
  const slack = q.length >= 8 ? 2 : q.length >= 5 ? 1 : 0;
  const scored = [];
  for (const area of data.areas) {
    const names = [norm(area.n), norm(area.kn)].filter(Boolean);
    let score = Infinity;
    for (const name of names) {
      if (name === q) score = Math.min(score, 0);
      else if (name.startsWith(q)) score = Math.min(score, 1);
      else if (name.includes(q)) score = Math.min(score, 2);
      else if (slack) {
        const d = Math.min(distance(name, q, slack), distance(name.slice(0, q.length), q, slack));
        if (d <= slack) score = Math.min(score, 2 + d);
      }
    }
    if (score < Infinity) scored.push({ area, score });
  }
  scored.sort((a, b) => a.score - b.score || KIND_ORDER.indexOf(a.area.t) - KIND_ORDER.indexOf(b.area.t) || a.area.n.length - b.area.n.length);
  return scored.slice(0, limit).map((s) => s.area);
}

/** "Adakamaranahalli, near Nelamangala". */
export const areaLabel = (area) => (area.near ? `${area.n}, near ${area.near}` : area.n);
