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

/** A link that opens the device's map app at the place (the app itself sends nothing). */
export function mapsLink(place) {
  const label = encodeURIComponent(place.n ?? KINDS[place.k]?.label ?? "Place");
  return `geo:${place.lat},${place.lon}?q=${place.lat},${place.lon}(${label})`;
}

/** A dialable phone number, or null. */
export function telLink(place) {
  if (!place.ph) return null;
  const digits = place.ph.replace(/[^\d+]/g, "");
  return digits.length >= 6 ? `tel:${digits}` : null;
}

let cache = null;
/** Load the places file once per page. */
export async function loadPlaces() {
  // The tag changes with the file, which browsers cache for a day.
  cache ??= fetch("/models/bengaluru_places.json?v=districts-1", { credentials: "same-origin" }).then((r) => {
    if (!r.ok) throw new Error("The Bengaluru places list is not available on this copy of VIGILIA.");
    return r.json();
  });
  return cache;
}

/** One position from the browser, as a promise. */
export function locate() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("This browser cannot share your location."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => reject(new Error(e.code === 1 ? "Location is blocked for this site. Allow it in your browser settings to find help near you." : "Your location could not be found. Try again outdoors.")),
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
    onError(new Error("This browser cannot share your location."));
    return () => {};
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
    (e) => onError(new Error(e.code === 1 ? "Location is blocked for this site. Allow it in your browser settings to find help near you." : "Your location could not be found. Try again outdoors.")),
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

