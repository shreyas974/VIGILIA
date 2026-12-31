import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ShortForecast, chance, paceFeatures, routeFeatures, shortFromJson } from "../src/forecast/short.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const model = shortFromJson(read("../../docs/models/browser/short_forecast_v1.json"));
const cases = read("../../tests/reference_cases/short_forecast.json");
const near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, `${i}: ${v} is not ${b[i]}`));

test("the browser computes the same features and chances as Python", () => {
  assert.equal(cases.length, 12);
  let onRoute = 0;
  for (const c of cases) {
    near(paceFeatures(c, model), c.pace);
    const route = routeFeatures(c, model);
    assert.equal(route === null, c.route === null);
    if (route) { near(route, c.route); onRoute += 1; }
    for (const task of ["stop", "stay", "leave"]) {
      const f = task === "leave" ? route : c.pace;
      if (f) near(model.horizons_s.map((h) => chance(model.tasks[task].horizons[h], f)), c[task]);
    }
  }
  assert.ok(onRoute > 0);
});

test("without positions it says why instead of showing a number", () => {
  const f = new ShortForecast(model);
  assert.deepEqual(f.update(5), { available: false, reason: "no-position" });
  f.add({ timeS: 0, lat: 12.97, lon: 77.59, accuracy: 10 });
  assert.deepEqual(f.update(5), { available: false, reason: "warming-up" });
  f.add({ timeS: 5, lat: 12.97, lon: 77.59, accuracy: 900 }); // a laptop's network guess
  assert.equal(f.path.t.length, 1);
  assert.equal(f.update(60).reason, "no-position");
});

test("standing and walking give the matching event, and the route only when there is one", () => {
  const walk = new ShortForecast(model, () => 20);
  for (let s = 0; s <= 90; s += 5) walk.add({ timeS: s, lat: 12.97 + (s * 1.3) / 111195, lon: 77.59, accuracy: 8 });
  const moving = walk.update(90);
  assert.equal(moving.still, false);
  assert.deepEqual(moving.events.map((e) => e.task), ["stop", "leave"]);
  const stand = new ShortForecast(model);
  for (let s = 0; s <= 90; s += 5) stand.add({ timeS: s, lat: 12.97, lon: 77.59, accuracy: 8 });
  assert.deepEqual(stand.update(90).events.map((e) => e.task), ["stay"]);
  for (const e of moving.events) for (const c of e.chances) assert.ok(c.p > 0 && c.p < 1);
});

test("a silence of the GPS over 20 s starts the minute again, and says so (phone test, 31 Dec 2026)", async () => {
  const { nextRows } = await import("../src/ui/journey.js");
  const { KN } = await import("../src/i18n-kn.js");
  const f = new ShortForecast(model);
  for (const s of [0, 10, 20, 30, 40]) f.add({ timeS: s, lat: 12.97, lon: 77.59, accuracy: 8 });
  assert.equal(f.update(45).reason, "warming-up", "the first minute of the walk");
  for (const s of [65, 75, 85]) f.add({ timeS: s, lat: 12.97, lon: 77.59, accuracy: 8 }); // 25 s without a position
  assert.equal(f.path.t[0], 65, "the positions before the silence are not used, as in training");
  const after = f.update(90);
  assert.equal(after.reason, "gap");
  assert.match(nextRows(after).note, /more than 20 seconds/);
  assert.ok(KN[nextRows(after).note], "in Kannada too");
  for (const s of [95, 105, 115, 125]) f.add({ timeS: s, lat: 12.97, lon: 77.59, accuracy: 8 });
  assert.equal(f.update(126).available, true, "a full minute again: the forecast is back");
});
