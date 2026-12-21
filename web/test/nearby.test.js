// Nearby help: distances, formatting, the covered area and the nearest search, on a tiny fixture
// (and on the real Bengaluru file when it has been built).

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { covered, distanceM, formatDistance, mapsLink, nearest, telLink } from "../src/nearby.js";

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

test("coverage, map links and phone links", () => {
  assert.equal(covered(fixture, 12.9716, 77.5946), true);
  assert.equal(covered(fixture, 37.77, -122.42), false);
  assert.match(mapsLink(fixture.places[0]), /^geo:12\.9763,77\.5929\?q=12\.9763,77\.5929\(Cubbon%20Park/);
  assert.equal(telLink(fixture.places[1]), "tel:08022942558");
  assert.equal(telLink(fixture.places[3]), null); // too short to be a real number
  assert.equal(telLink(fixture.places[0]), null);
});

const real = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data", "processed", "web_models", "bengaluru_places.json");
test("the built Bengaluru file finds a police station near Majestic", { skip: existsSync(real) ? false : "run vigilia.data.bengaluru build" }, () => {
  const data = JSON.parse(readFileSync(real, "utf8"));
  const [police] = nearest(data, 12.9767, 77.5713, ["police"], 1); // Kempegowda bus station
  assert.ok(police.distance < 3000, `${police.n} at ${police.distance} m`);
  assert.ok(data.attribution.includes("OpenStreetMap"));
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
