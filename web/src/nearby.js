/**
 * Nearby help in Bengaluru from OpenStreetMap (`/models/bengaluru_places.json`, built by
 * `vigilia.data.bengaluru`). The whole file is downloaded and searched on the phone, so the
 * person's position is never sent anywhere.
 */

export const KINDS = Object.freeze({
  police: { label: "Police station", plural: "Police stations" },
  hospital: { label: "Hospital", plural: "Hospitals" },
  pharmacy: { label: "Pharmacy", plural: "Pharmacies" },
  clinic: { label: "Clinic", plural: "Clinics" },
  metro: { label: "Metro station", plural: "Metro stations" },
  railway: { label: "Railway station", plural: "Railway stations" },
  fuel: { label: "Fuel station", plural: "Fuel stations" },
  bus_stop: { label: "Bus stop", plural: "Bus stops" },
});

const EARTH_RADIUS_M = 6371008.8;
const DEDUPE_RADIUS_M = 150;
const NON_STATION_POLICE = /\b(director\s+general|commis+ioner\s+office|commis+ioner\s+of\s+police|assis+tant\s+commis+ioner|headquarters)\b/i;
const EYE_OR_VISION = /\b(eye|vision|netralaya|nethralaya|nethradhama|optical|optometr\w*)\b/i;
const CLINIC_NAME = /\b(clinic|polyclinic|dental)\b/i;
const DIAGNOSTICS_NAME = /\b(diagnostics?|pathology|laboratory|scan\s+cent\w*)\b/i;

const normPlaceName = (name) => String(name ?? "").toLowerCase().replace(/\s+/g, "").trim();

/** Whether a police entry is an administrative office rather than a public police station. */
export function isNonStationPolice(place) {
  return place?.k === "police" && Boolean(place.n) && NON_STATION_POLICE.test(place.n);
}

/** Whether an OSM `hospital` entry is actually a clinic, diagnostics centre, or eye/vision clinic. */
export function isNonEmergencyHospital(place) {
  if (place?.k !== "hospital" || !place.n) return false;
  if (EYE_OR_VISION.test(place.n) || CLINIC_NAME.test(place.n)) return true;
  if (DIAGNOSTICS_NAME.test(place.n) && !/\bhospitals?\b/i.test(place.n)) return true;
  return false;
}

const metadataScore = (p) => (p.ph ? 2 : 0) + (p.em ? 2 : 0) + (p.kn ? 1 : 0) + (p.oh ? 1 : 0);

/**
 * Clean loaded Bengaluru places at runtime (without modifying the data file):
 * - exclude non-station police offices (Director General, Commissioner Office, Headquarters)
 * - move clinics, diagnostics centres and eye/vision clinics out of `hospital` into `clinic`
 * - deduplicate entries of the same kind and case/space-insensitive name within 150 m
 */
export function cleanPlaces(data) {
  if (!data || !Array.isArray(data.places)) return data;
  const kept = [];
  const byKey = new Map();
  for (const raw of data.places) {
    if (isNonStationPolice(raw)) continue;
    const place = isNonEmergencyHospital(raw) ? { ...raw, k: "clinic" } : { ...raw };
    const norm = normPlaceName(place.n);
    if (!norm) {
      kept.push(place);
      continue;
    }
    const bucketKey = `${place.k}:${norm}`;
    const group = byKey.get(bucketKey);
    const dup = group?.find((existing) => distanceM(existing.lat, existing.lon, place.lat, place.lon) <= DEDUPE_RADIUS_M);
    if (dup) {
      // Keep the richer record's coordinates/fields, filling any missing metadata from the duplicate.
      if (metadataScore(place) > metadataScore(dup)) {
        const merged = { ...dup, ...place };
        if (!merged.ph && dup.ph) merged.ph = dup.ph;
        if (!merged.kn && dup.kn) merged.kn = dup.kn;
        if (!merged.oh && dup.oh) merged.oh = dup.oh;
        if (!merged.em && dup.em) merged.em = dup.em;
        Object.assign(dup, merged);
      } else {
        if (!dup.ph && place.ph) dup.ph = place.ph;
        if (!dup.kn && place.kn) dup.kn = place.kn;
        if (!dup.oh && place.oh) dup.oh = place.oh;
        if (!dup.em && place.em) dup.em = place.em;
      }
      continue;
    }
    if (group) group.push(place);
    else byKey.set(bucketKey, [place]);
    kept.push(place);
  }
  return { ...data, places: kept };
}

/**
 * Separate overlapping 2D points (e.g. map pin pixel coordinates) so every pair is at least
 * `minDist` apart while staying close to its true location.
 */
export function separatePoints(points, minDist = 34) {
  const out = points.map((p) => ({ x: p.x, y: p.y }));
  for (let pass = 0; pass < 16; pass++) {
    let moved = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const dx = out[j].x - out[i].x;
        const dy = out[j].y - out[i].y;
        const d = Math.hypot(dx, dy);
        if (d >= minDist) continue;
        moved = true;
        const push = (minDist - d) / 2 + 0.25;
        let ux;
        let uy;
        if (d < 1e-6) {
          const angle = ((i + j) * 2.399963229728653) % (Math.PI * 2);
          ux = Math.cos(angle);
          uy = Math.sin(angle);
        } else {
          ux = dx / d;
          uy = dy / d;
        }
        out[i].x -= ux * push;
        out[i].y -= uy * push;
        out[j].x += ux * push;
        out[j].y += uy * push;
      }
    }
    if (!moved) break;
  }
  return out;
}

/** Great-circle distance in metres. */
export function distanceM(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** "350 m", "1.2 km", "12 km". */
export function formatDistance(m) {
  if (m < 950) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  return m < 9950 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 1000)} km`;
}

/** Whether a point lies in the area the file covers. */
export function covered(data, lat, lon) {
  const [south, west, north, east] = data.bbox;
  return lat >= south && lat <= north && lon >= west && lon <= east;
}

/** The `count` nearest places of the given kinds, with their distance in metres. */
export function nearest(data, lat, lon, kinds, count = 10) {
  const wanted = new Set(kinds);
  const out = [];
  for (const place of data.places) {
    if (!wanted.has(place.k)) continue;
    out.push({ ...place, distance: distanceM(lat, lon, place.lat, place.lon) });
  }
  out.sort((a, b) => a.distance - b.distance);
  return out.slice(0, count);
}

/** Detect the map-link platform from a Navigator-like object: "android", "ios" or "other". */
export function mapsPlatform(nav = globalThis.navigator) {
  const ua = String(nav?.userAgent ?? "");
  if (/Android/i.test(ua)) return "android";
  if (/iPhone|iPad|iPod/i.test(ua) || (nav?.platform === "MacIntel" && Number(nav?.maxTouchPoints) > 1)) return "ios";
  return "other";
}

/**
 * Build the "Open in maps" link target per platform:
 * - Android: geo:lat,lon?q=lat,lon(Name)
 * - iOS/iPadOS: https://maps.apple.com/?q=NAME&ll=LAT,LON
 * - Everything else (desktop): https://www.google.com/maps/search/?api=1&query=LAT,LON (new tab)
 */
export function mapsTarget(place, nav = globalThis.navigator) {
  const label = encodeURIComponent(place.n ?? KINDS[place.k]?.label ?? "Place");
  const platform = mapsPlatform(nav);
  if (platform === "android") {
    return { href: `geo:${place.lat},${place.lon}?q=${place.lat},${place.lon}(${label})`, newTab: false };
  }
  if (platform === "ios") {
    return { href: `https://maps.apple.com/?q=${label}&ll=${place.lat},${place.lon}`, newTab: false };
  }
  return { href: `https://www.google.com/maps/search/?api=1&query=${place.lat},${place.lon}`, newTab: true };
}

/** A link that opens the device's map app (or web maps on desktop) at the place. */
export function mapsLink(place, nav = globalThis.navigator) {
  return mapsTarget(place, nav).href;
}

/** HTML attributes for an "Open in maps" anchor, including target/rel on desktop. */
export function mapsLinkAttrs(place, nav = globalThis.navigator) {
  const { href, newTab } = mapsTarget(place, nav);
  const safe = href.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  return newTab ? `href="${safe}" target="_blank" rel="noopener"` : `href="${safe}"`;
}

/** A dialable phone number, or null. */
export function telLink(place) {
  if (!place.ph) return null;
  const digits = place.ph.replace(/[^\d+]/g, "");
  return digits.length >= 6 ? `tel:${digits}` : null;
}

let cache = null;
/** Load and clean the places file once per page (shared in-flight promise, never caches failures). */
export function loadPlaces() {
  // The tag changes with the file, which browsers cache for a day.
  cache ??= fetch("/models/bengaluru_places.json?v=districts-1", { credentials: "same-origin" })
    .then((r) => {
      if (!r.ok) throw new Error("The Bengaluru places list is not available on this copy of VIGILIA.");
      return r.json();
    })
    .then(cleanPlaces)
    .catch((error) => {
      cache = null;
      throw error;
    });
  return cache;
}

/** Reset the cached places list (used by tests). */
export function resetPlacesCache() {
  cache = null;
}

/** Friendly message for geolocation unavailability, permission denial or timeout. */
export function geolocationErrorMessage(error) {
  if (!error) return "Location is not available in this browser. Type your area instead.";
  if (error.code === 1) return "Location is blocked for this site. Allow it in your browser settings, or type your area instead.";
  if (error.code === 3) return "Finding your location timed out. Try again, or type your area instead.";
  return "Your location could not be found. Try again outdoors, or type your area instead.";
}

/** One position from the browser, as a promise. */
export function locate() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error(geolocationErrorMessage(null)));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => reject(new Error(geolocationErrorMessage(e))),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 30000 },
    );
  });
}

/**
 * Follow the position as it changes (the browser's own location, never sent anywhere): calls
 * `onFix({lat, lon, accuracy, heading, speed, at})` on every fix (heading in degrees from north
 * and speed in m/s, or null when the device does not know them) and `onError(Error)` on failure. Returns `stop()`.
 */
export function watchLocation(onFix, onError) {
  if (!navigator.geolocation) {
    let active = true;
    queueMicrotask(() => {
      if (active) onError(new Error(geolocationErrorMessage(null)));
    });
    return () => { active = false; };
  }
  const id = navigator.geolocation.watchPosition(
    (p) => onFix({
      lat: p.coords.latitude,
      lon: p.coords.longitude,
      accuracy: p.coords.accuracy,
      heading: Number.isFinite(p.coords.heading) ? p.coords.heading : null,
      speed: Number.isFinite(p.coords.speed) ? p.coords.speed : null,
      at: p.timestamp,
    }),
    (e) => onError(new Error(geolocationErrorMessage(e))),
    { enableHighAccuracy: true, timeout: 30000, maximumAge: 5000 },
  );
  return () => navigator.geolocation.clearWatch(id);
}

/** Places of the given kinds inside a [south, west, north, east] box, at most `limit`. */
export function within(data, [south, west, north, east], kinds, limit = 300) {
  const wanted = new Set(kinds);
  const out = [];
  for (const place of data.places) {
    if (!wanted.has(place.k) || place.lat < south || place.lat > north || place.lon < west || place.lon > east) continue;
    out.push(place);
    if (out.length >= limit) break;
  }
  return out;
}

/** Fixes at or under this accuracy are GPS-grade: good for a trail and for "you are here". */
export const PRECISE_M = 50;
/** Fixes over this accuracy are too rough to say which help is nearest. */
export const USABLE_M = 500;

/**
 * How good a fix is, in words. Phones with GPS usually give 5-30 m; laptops and desktops have no
 * GPS and estimate from Wi-Fi or the internet connection, often hundreds of metres to kilometres
 * off, which puts the marker in the wrong street or even the wrong area.
 */
export function accuracyNote(metres) {
  const m = formatDistance(metres);
  if (metres <= PRECISE_M) return { level: "precise", badge: `±${m}`, note: "" };
  if (metres <= USABLE_M) {
    return { level: "rough", badge: `±${m}`, note: `Your position is approximate (±${m}); the marker may be a street or two off.` };
  }
  return {
    level: "very-rough",
    badge: `±${m}`,
    note: `This device is only estimating your position from Wi-Fi or the network (±${m}), so the marker may be in the wrong place. Turn on precise location or GPS, or open VIGILIA on your phone.`,
  };
}

