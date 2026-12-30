// The early forecast in the browser (web/src/forecast): the same numbers as the Python model it was
// fitted with, the promises it makes (a missing signal adds nothing, a stronger one never lowers it),
// and the sensors that feed it.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { test } from "node:test";
import { Forecast, forecastFromJson, setName } from "../src/forecast/model.js";
import { MotionSensor, features, lastWindow, probabilities } from "../src/forecast/movement.js";
import { PaceTracker } from "../src/forecast/pace.js";
import { EarlyForecast } from "../src/forecast/session.js";

const settings = JSON.parse(readFileSync(new URL("../../docs/models/forecast_v2_browser.json", import.meta.url)));
const model = forecastFromJson(settings);
const cases = JSON.parse(gunzipSync(readFileSync(new URL("../../tests/reference_cases/forecast.json.gz", import.meta.url))));
const near = (a, b, tolerance, what) => assert.ok(Math.abs(a - b) <= tolerance, `${what}: ${a} is not ${b}`);
const QUIET = { sound: 0, running: 0, speed: 1.2, route: 0 };

test("the movement model gives the numbers of the Python one", () => {
  cases.movement.windows.forEach((window, i) => {
    const x = features(window);
    x.forEach((v, k) => near(v, cases.movement.features[i][k], 1e-9, `window ${i}, feature ${k}`));
    probabilities(x, model.movement).forEach((p, k) => near(p, cases.movement.probabilities[i][k], 1e-9, `window ${i}, class ${k}`));
  });
});

test("the forecast gives the numbers of the Python one, for every set of signals", () => {
  const sets = new Set();
  cases.walks.forEach((walk, w) => {
    const has = (name) => walk.available.includes(name);
    sets.add(setName(model, walk.available));
    const forecast = new Forecast(model);
    walk.sound.forEach((sound, k) => {
      const ahead = forecast.update({
        sound,
        running: has("movement") ? walk.running[k] : null,
        speed: has("location") ? walk.speed[k] : null,
        route: has("route") ? walk.route[k] : null,
      }, walk.dark);
      ahead.scores.forEach((s, h) => near(s, walk.scores[k][h], 1e-9, `walk ${w}, step ${k}, horizon ${h}`));
      if (!k) ahead.halfWidth.forEach((v, h) => near(v, walk.half_width[h], 1e-9, `walk ${w}, band ${h}`));
    });
  });
  assert.equal(sets.size, 6);
});

test("on a quiet walk it never asks, whichever signals are there", () => {
  for (const off of [[], ["running"], ["speed", "route"], ["running", "speed", "route"], ["route"]]) {
    for (const dark of [false, true]) {
      const forecast = new Forecast(model);
      const reading = { ...QUIET, ...Object.fromEntries(off.map((k) => [k, null])) };
      for (let k = 0; k < 720; k++) assert.equal(forecast.update(reading, dark).ask, false, `${off} dark ${dark} step ${k}`);
    }
  }
});

test("a missing signal adds nothing and widens the band; a stronger sign never lowers the forecast", () => {
  const all = new Forecast(model);
  const deaf = new Forecast(model);
  let a, b;
  for (let k = 0; k < 30; k++) {
    a = all.update({ ...QUIET, running: 0.95 });
    b = deaf.update({ ...QUIET, running: null });
  }
  assert.ok(a.shares.hurry > 0.5, "running counts");
  assert.equal(b.shares.hurry, 0);
  b.halfWidth.forEach((v, h) => assert.ok(v > a.halfWidth[h]));
  for (const [name, low, high] of [["sound", 0.5, 3], ["running", 0.7, 0.99], ["route", 0.2, 1.5]]) {
    const [weak, strong] = [low, high].map((value) => {
      const f = new Forecast(model);
      let last;
      for (let k = 0; k < 12; k++) last = f.update({ ...QUIET, [name]: value });
      return last;
    });
    strong.scores.forEach((s, h) => assert.ok(s >= weak.scores[h], `${name}, horizon ${h}`));
  }
  assert.equal(new Forecast(model).update({ ...QUIET, sound: null }), null, "no forecast without the microphone");
});

test("what lasts counts more than what flashes by, and an answer clears it", () => {
  const forecast = new Forecast(model);
  const first = forecast.update({ ...QUIET, running: 0.95 }).scores[1];
  let later;
  for (let k = 0; k < 20; k++) later = forecast.update({ ...QUIET, running: 0.95 }).scores[1];
  assert.ok(later > first + 0.5, `${later} after a while, ${first} at first`);
  forecast.reset();
  near(forecast.update(QUIET).scores[1], 0, 1e-12, "after the answer");
});

test("settings with a weight below zero are refused", () => {
  assert.throws(() => forecastFromJson({ ...settings, weights: settings.weights.map((row) => row.map((w, i) => (i ? w : -0.1))) }));
  assert.throws(() => forecastFromJson({ ...settings, version: 1 }));
});

test("motion readings: a 20 Hz window from an uneven stream, and none across a gap", () => {
  const steady = Array.from({ length: 400 }, (_, i) => [i / 60, 1 + 0.2 * Math.sin((2 * Math.PI * 2 * i) / 60)]);
  const window = lastWindow(steady, steady.at(-1)[0]);
  assert.equal(window.length, 100);
  near(window[50], 1 + 0.2 * Math.sin(2 * Math.PI * 2 * (steady.at(-1)[0] - 2.5)), 2e-3, "interpolated");
  assert.equal(lastWindow(steady.filter(([t]) => t < 3 || t > 3.8), steady.at(-1)[0]), null);
  assert.equal(lastWindow(steady.slice(-100), steady.at(-1)[0]), null, "too short");
});

test("the motion sensor asks iPhones first, and says when a device has none", async () => {
  assert.equal(await MotionSensor.ask({}), false);
  assert.equal(await MotionSensor.ask({ DeviceMotionEvent: class {} }), true);
  assert.equal(await MotionSensor.ask({ DeviceMotionEvent: { requestPermission: async () => "granted" } }), true);
  assert.equal(await MotionSensor.ask({ DeviceMotionEvent: { requestPermission: async () => { throw new Error("no tap"); } } }), false);
  const heard = {};
  const target = { addEventListener: (name, f) => (heard[name] = f), removeEventListener: (name) => delete heard[name], performance: { now: () => 7000 } };
  const sensor = new MotionSensor(model.movement, target);
  const started = sensor.start();
  for (let i = 0; i <= 420; i++) heard.devicemotion({ timeStamp: (i * 1000) / 60, accelerationIncludingGravity: { x: 0, y: 0, z: 9.80665 } });
  assert.equal(await started, true);
  const still = sensor.update();
  assert.ok(still.available && still.still > 0.9, JSON.stringify(still));
  sensor.stop();
  assert.deepEqual(heard, {});
  assert.equal(sensor.update().available, false);
});

test("pace comes from good positions only, and an old position says nothing", () => {
  const pace = new PaceTracker();
  const north = (m) => 12.97 + m / 111195;
  for (let t = 0; t <= 60; t += 2) pace.add({ timeS: t, lat: north(1.3 * t), lon: 77.59, accuracy: 8 });
  near(pace.update(60).speed, 1.3, 1e-6, "walking");
  pace.add({ timeS: 62, lat: north(900), lon: 77.59, accuracy: 300 });
  near(pace.update(62).speed, 1.3, 1e-6, "a rough position is ignored");
  assert.equal(pace.update(121).available, false);
  const fresh = new PaceTracker();
  fresh.add({ timeS: 0, lat: 12.97, lon: 77.59, accuracy: 5 });
  assert.equal(fresh.update(5).available, false, "one position is no pace");
});

test("GPS wobble is not pace: a still phone reads 0, and a rough one cannot tell", () => {
  const north = (m) => 12.97 + m / 111195;
  const wobble = [0, 9, -7, 11, -4, 8, -10, 6, -3, 10, -8, 5, -6, 9, -9, 7, -5, 11, -2, 8, -7, 10, -4, 6, -11, 9, -6, 3, -9, 8, 0];
  const still = new PaceTracker();
  wobble.forEach((m, i) => still.add({ timeS: i * 2, lat: north(m), lon: 77.59, accuracy: 12 }));
  assert.deepEqual(still.update(60), { available: true, speed: 0 }, "a phone lying still under ±12 m GPS");
  const rough = new PaceTracker();
  wobble.forEach((m, i) => rough.add({ timeS: i * 2, lat: north(m * 3), lon: 77.59, accuracy: 40 }));
  assert.equal(rough.update(60).available, false, "±40 m could hide a slow walk, so the pace is unknown, never a stop");
  const walk = new PaceTracker();
  for (let t = 0; t <= 60; t += 2) walk.add({ timeS: t, lat: north(1.3 * t + wobble[t / 2] / 3), lon: 77.59, accuracy: 12 });
  assert.ok(walk.update(60).speed > 1, "a walk still shows through ±12 m");
});

test("during a walk: an extra update changes nothing, and a pause lets the signs fade", () => {
  const body = { available: true, still: 0, walking: 0.05, running: 0.95 };
  const early = new EarlyForecast({ model, motion: { update: () => body }, dark: () => true });
  const heard = { sound: { available: true, llr: 0 } };
  let last;
  for (let t = 5; t <= 60; t += 5) last = early.update(t, heard);
  assert.equal(last.dark, true);
  assert.equal(last.body, "running");
  assert.equal(early.update(61, heard), last, "the person pressed something between two updates");
  Object.assign(body, { walking: 0.95, running: 0.05 });
  assert.ok(early.update(361, heard).scores[1] < last.scores[1] - 0.5, "five minutes with the page paused");
});
