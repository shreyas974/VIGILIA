// Nearby help: distances, formatting, the covered area and the nearest search, on a tiny fixture
// (and on the real Bengaluru file when it has been built).

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  cleanPlaces,
  covered,
  distanceM,
  formatDistance,
  geolocationErrorMessage,
  isNonEmergencyHospital,
  isNonStationPolice,
  loadPlaces,
  mapsLink,
  mapsLinkAttrs,
  mapsPlatform,
  mapsTarget,
  nearest,
  resetPlacesCache,
  separatePoints,
  telLink,
} from "../src/nearby.js";
import { KN } from "../src/i18n-kn.js";

const fixture = {
  bbox: [12.8, 77.4, 13.2, 77.85],
  places: [
    { k: "police", lat: 12.9763, lon: 77.5929, n: "Cubbon Park Police Station" },
    { k: "police", lat: 12.9352, lon: 77.6245, n: "Koramangala Police Station", ph: "080 2294 2558" },
    { k: "hospital", lat: 12.9592, lon: 77.6974, n: "Far Hospital" },
    { k: "hospital", lat: 12.9719, lon: 77.5937, n: "Near Hospital", ph: "112" },
  ],
};

test("great-circle distance", () => {
  assert.equal(distanceM(12.97, 77.59, 12.97, 77.59), 0);
  const oneDegreeLat = distanceM(12, 77.59, 13, 77.59);
  assert.ok(Math.abs(oneDegreeLat - 111195) < 10, `${oneDegreeLat}`);
});

test("distances read naturally", () => {
  assert.equal(formatDistance(3), "10 m");
  assert.equal(formatDistance(347), "350 m");
  assert.equal(formatDistance(1234), "1.2 km");
  assert.equal(formatDistance(23456), "23 km");
});

test("nearest places of a kind, closest first", () => {
  const found = nearest(fixture, 12.9716, 77.5946, ["hospital"], 5);
  assert.deepEqual(found.map((p) => p.n), ["Near Hospital", "Far Hospital"]);
  assert.ok(found[0].distance < found[1].distance);
  assert.equal(nearest(fixture, 12.9716, 77.5946, ["police"], 1)[0].n, "Cubbon Park Police Station");
  assert.deepEqual(nearest(fixture, 12.9716, 77.5946, ["metro"]), []);
});

test("coverage, map links per platform and phone links", () => {
  assert.equal(covered(fixture, 12.9716, 77.5946), true);
  assert.equal(covered(fixture, 37.77, -122.42), false);

  const android = { userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8)" };
  const iphone = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)" };
  const ipados = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 5 };
  const desktop = { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", platform: "Win32", maxTouchPoints: 0 };

  assert.equal(mapsPlatform(android), "android");
  assert.equal(mapsPlatform(iphone), "ios");
  assert.equal(mapsPlatform(ipados), "ios");
  assert.equal(mapsPlatform(desktop), "other");

  assert.match(mapsLink(fixture.places[0], android), /^geo:12\.9763,77\.5929\?q=12\.9763,77\.5929\(Cubbon%20Park/);
  assert.equal(mapsTarget(fixture.places[0], android).newTab, false);
  assert.doesNotMatch(mapsLinkAttrs(fixture.places[0], android), /target="_blank"/);

  assert.equal(
    mapsLink(fixture.places[0], iphone),
    "https://maps.apple.com/?q=Cubbon%20Park%20Police%20Station&ll=12.9763,77.5929",
  );
  assert.equal(
    mapsLink(fixture.places[0], ipados),
    "https://maps.apple.com/?q=Cubbon%20Park%20Police%20Station&ll=12.9763,77.5929",
  );
  assert.equal(mapsTarget(fixture.places[0], iphone).newTab, false);

  assert.equal(
    mapsLink(fixture.places[0], desktop),
    "https://www.google.com/maps/search/?api=1&query=12.9763,77.5929",
  );
  assert.equal(mapsTarget(fixture.places[0], desktop).newTab, true);
  assert.equal(
    mapsLinkAttrs(fixture.places[0], desktop),
    'href="https://www.google.com/maps/search/?api=1&amp;query=12.9763,77.5929" target="_blank" rel="noopener"',
  );

  assert.equal(telLink(fixture.places[1]), "tel:08022942558");
  assert.equal(telLink(fixture.places[3]), null); // too short to be a real number
  assert.equal(telLink(fixture.places[0]), null);
});

test("cleanPlaces deduplicates nearby duplicates, excludes police offices, and separates clinics from hospitals", () => {
  const dirty = {
    bbox: fixture.bbox,
    places: [
      { k: "police", lat: 12.976221, lon: 77.598291, n: "Cubbon Park Police Station" },
      { k: "police", lat: 12.97624, lon: 77.598346, n: "  cubbon  park police station ", kn: "ಕಬ್ಬನ್ ಪಾರ್ಕ್", ph: "08022942558" },
      { k: "police", lat: 12.9900, lon: 77.5983, n: "Cubbon Park Police Station" }, // > 150 m away: kept
      { k: "police", lat: 12.977476, lon: 77.60111, n: "Additional Director General of Police" },
      { k: "police", lat: 12.969471, lon: 77.587801, n: "Police Headquarters" },
      { k: "police", lat: 12.984586, lon: 77.594513, n: "Commissioner Office" },
      { k: "police", lat: 12.9846, lon: 77.5945, n: "Commisioner of Police" },
      { k: "hospital", lat: 12.98295, lon: 77.604348, n: "Bowring and Lady Curzon Hospitals" },
      { k: "hospital", lat: 12.981505, lon: 77.601194, n: "Mallya Audikesh Diagnostics Center" },
      { k: "hospital", lat: 12.96714, lon: 77.609448, n: "Narayana Netralaya" },
      { k: "hospital", lat: 12.96523, lon: 77.610433, n: "Alisa Eye Hospital" },
      { k: "hospital", lat: 12.851725, lon: 77.668147, n: "Apollo Clinic" },
      { k: "hospital", lat: 12.905, lon: 77.605, n: "Usha Vikranth Diagnostic Center and Hospital" },
    ],
  };

  assert.equal(isNonStationPolice({ k: "police", n: "Additional Director General of Police" }), true);
  assert.equal(isNonStationPolice({ k: "police", n: "Commissioner Office" }), true);
  assert.equal(isNonStationPolice({ k: "police", n: "Police Headquarters" }), true);
  assert.equal(isNonStationPolice({ k: "police", n: "Cubbon Park Police Station" }), false);

  assert.equal(isNonEmergencyHospital({ k: "hospital", n: "Mallya Audikesh Diagnostics Center" }), true);
  assert.equal(isNonEmergencyHospital({ k: "hospital", n: "Narayana Netralaya" }), true);
  assert.equal(isNonEmergencyHospital({ k: "hospital", n: "Apollo Clinic" }), true);
  assert.equal(isNonEmergencyHospital({ k: "hospital", n: "Bowring and Lady Curzon Hospitals" }), false);
  assert.equal(isNonEmergencyHospital({ k: "hospital", n: "Usha Vikranth Diagnostic Center and Hospital" }), false);

  const cleaned = cleanPlaces(dirty);
  const police = cleaned.places.filter((p) => p.k === "police");
  assert.equal(police.length, 2, "deduped within 150 m and excluded offices, kept far duplicate");
  assert.equal(police[0].ph, "08022942558", "richer duplicate metadata preserved");
  assert.equal(police[0].kn, "ಕಬ್ಬನ್ ಪಾರ್ಕ್");

  const hospitals = cleaned.places.filter((p) => p.k === "hospital").map((p) => p.n);
  const clinics = cleaned.places.filter((p) => p.k === "clinic").map((p) => p.n);
  assert.deepEqual(hospitals, ["Bowring and Lady Curzon Hospitals", "Usha Vikranth Diagnostic Center and Hospital"]);
  assert.deepEqual(clinics, ["Mallya Audikesh Diagnostics Center", "Narayana Netralaya", "Alisa Eye Hospital", "Apollo Clinic"]);
});

test("separatePoints offsets overlapping marker coordinates to keep every pin clickable", () => {
  const pts = [{ x: 100, y: 100 }, { x: 100, y: 100 }, { x: 104, y: 102 }, { x: 300, y: 300 }];
  const out = separatePoints(pts, 34);
  for (let i = 0; i < out.length; i++) {
    for (let j = i + 1; j < out.length; j++) {
      const d = Math.hypot(out[j].x - out[i].x, out[j].y - out[i].y);
      assert.ok(d >= 33.5, `pair (${i},${j}) too close: ${d}`);
    }
  }
  assert.deepEqual(out[3], { x: 300, y: 300 }, "distant pin does not move");
});

test("loadAreas shares in-flight promise, auto-retries once, and clears cache on failure", async () => {
  const { loadAreas, resetAreasCache } = await import("../src/area-search.js");
  const realFetch = globalThis.fetch;
  try {
    // 1. Fails once, auto-retry succeeds; concurrent calls share the promise.
    resetAreasCache();
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      if (calls === 1) throw new Error("Failed to fetch");
      return { ok: true, json: async () => ({ areas: [{ n: "Indiranagar", t: "suburb", lat: 12.97, lon: 77.64 }] }) };
    };
    const [a, b] = await Promise.all([loadAreas(), loadAreas()]);
    assert.equal(calls, 2, "1 initial failed attempt + 1 auto-retry, shared by both callers");
    assert.equal(a, b);
    const c = await loadAreas();
    assert.equal(calls, 2, "resolved result stays cached");
    assert.equal(c, a);

    // 2. Both attempts fail: cache is cleared so a later retry fetches again.
    resetAreasCache();
    calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      if (calls <= 2) throw new Error("Failed to fetch");
      return { ok: true, json: async () => ({ areas: [] }) };
    };
    await assert.rejects(() => loadAreas(), /Failed to fetch/);
    assert.equal(calls, 2);
    const retried = await loadAreas();
    assert.equal(calls, 3, "retry after failure triggers a fresh fetch");
    assert.deepEqual(retried, { areas: [] });
  } finally {
    globalThis.fetch = realFetch;
    resetAreasCache();
  }
});

test("loadPlaces shares one in-flight promise, cleans places, and clears cache on failure", async () => {
  const realFetch = globalThis.fetch;
  try {
    resetPlacesCache();
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      if (calls === 1) throw new Error("network down");
      return { ok: true, json: async () => ({ bbox: fixture.bbox, places: [{ k: "police", lat: 12.97, lon: 77.59, n: "Police Headquarters" }] }) };
    };
    await assert.rejects(() => loadPlaces(), /network down/);
    const [p1, p2] = await Promise.all([loadPlaces(), loadPlaces()]);
    assert.equal(calls, 2, "shared in-flight promise after clearing failed cache");
    assert.equal(p1, p2);
    assert.deepEqual(p1.places, [], "loaded data is cleaned at load time");
  } finally {
    globalThis.fetch = realFetch;
    resetPlacesCache();
  }
});

test("geolocation error messages cover unavailable, denied, timeout and failure, with Kannada translations", () => {
  const messages = [
    geolocationErrorMessage(null),
    geolocationErrorMessage({ code: 1 }),
    geolocationErrorMessage({ code: 2 }),
    geolocationErrorMessage({ code: 3 }),
  ];
  assert.equal(new Set(messages).size, 4);
  for (const msg of messages) {
    assert.match(msg, /area/i, "offers the type-an-area fallback");
    assert.ok(msg in KN, `missing Kannada translation: ${msg}`);
  }
});

const real = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data", "processed", "web_models", "bengaluru_places.json");
test("the built Bengaluru file finds clean police stations and hospitals near MG Road and Majestic", { skip: existsSync(real) ? false : "run vigilia.data.bengaluru build" }, () => {
  const data = cleanPlaces(JSON.parse(readFileSync(real, "utf8")));
  const [police] = nearest(data, 12.9767, 77.5713, ["police"], 1); // Kempegowda bus station
  assert.ok(police.distance < 3000, `${police.n} at ${police.distance} m`);
  assert.ok(data.attribution.includes("OpenStreetMap"));

  const mgPolice = nearest(data, 12.9756, 77.6066, ["police"], 10).map((p) => p.n);
  assert.equal(mgPolice.filter((n) => n === "Cubbon Park Police Station").length, 1, "Cubbon Park deduped");
  assert.ok(!mgPolice.some((n) => /Director General|Headquarters|Commis+ioner/i.test(n ?? "")), "no non-station police offices");

  const mgHospitals = nearest(data, 12.9756, 77.6066, ["hospital"], 6).map((p) => p.n);
  assert.ok(!mgHospitals.some((n) => /Diagnostics|Netralaya|Eye|Clinic/i.test(n ?? "")), `hospitals had clinic/eye/diagnostic: ${mgHospitals.join(", ")}`);
});

test("areas: typed names find the right place, typos and Kannada included", async () => {
  const { searchAreas, areaLabel } = await import("../src/area-search.js");
  const data = {
    areas: [
      { n: "Adakamaranahalli", kn: "ಅಡಕಿಮಾರನಹಳ್ಳಿ", t: "neighbourhood", lat: 13.0657, lon: 77.44253, near: "Nelamangala" },
      { n: "Adakamaranahalli", kn: "ಅಡಕಮಾರನಹಳ್ಳಿ", t: "village", lat: 12.94686, lon: 77.30957, near: "Magadi" },
      { n: "Nelamangala", kn: "ನೆಲಮಂಗಲ", t: "town", lat: 13.0979, lon: 77.3919 },
    ],
  };
  assert.equal(searchAreas(data, "adakamaranhali").length, 2); // a missing letter
  assert.equal(areaLabel(searchAreas(data, "Adakamaranahalli")[0]), "Adakamaranahalli, near Nelamangala");
  assert.equal(searchAreas(data, "ನೆಲಮಂಗಲ")[0].n, "Nelamangala");
  assert.equal(searchAreas(data, "nela")[0].n, "Nelamangala");
  assert.deepEqual(searchAreas(data, "x"), []);
});
