// The weather and the sea level: only checked numbers get through, and nothing about the person goes out.

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";

import { TOO_OLD, allowWeather, loadWeather, readSky, readTide, weatherAdvice, weatherAllowed, weatherSign, weatherWords } from "../src/environment/weather.js";

const MINUTE = 60000, HOUR = 60 * MINUTE;
const NOW = Date.parse("2026-12-26T16:40:00+05:30");
const stamp = (ms) => new Date(ms + 5.5 * HOUR).toISOString().slice(0, 16);
const hour0 = Date.parse("2026-12-26T16:00:00+05:30"), midnight = Date.parse("2026-12-26T00:00:00+05:30");

const sky = (current = {}, more = {}) => ({
  current: { time: stamp(NOW - 10 * MINUTE), temperature_2m: 26.4, apparent_temperature: 28.1, relative_humidity_2m: 60, precipitation: 0, weather_code: 1, cloud_cover: 25, wind_speed_10m: 3, wind_direction_10m: 90, visibility: 20000, is_day: 1, ...current },
  hourly: { time: [0, 1, 2, 3, 4, 5, 6].map((h) => stamp(hour0 + h * HOUR)), precipitation_probability: [5, 10, 15, 20, 10, 5, 0], precipitation: Array(7).fill(0), weather_code: Array(7).fill(1), temperature_2m: Array(7).fill(26) },
  daily: { sunrise: [stamp(midnight + 6.65 * HOUR), stamp(midnight + 30.65 * HOUR)], sunset: [stamp(midnight + 18 * HOUR), stamp(midnight + 42 * HOUR)] },
  ...more,
});
const sea = (level = (h) => 0.5 * Math.sin((h / 12.4) * 2 * Math.PI)) => ({ hourly: { time: [...Array(48)].map((_, h) => stamp(midnight + h * HOUR)), sea_level_height_msl: [...Array(48)].map((_, h) => level(h)) }, current: { wave_height: 0.7 } });

const memory = () => {
  const kept = new Map();
  return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, String(v)), removeItem: (k) => void kept.delete(k) };
};
beforeEach(() => {
  for (const name of ["localStorage", "sessionStorage"]) Object.defineProperty(globalThis, name, { configurable: true, value: memory() });
});
const reply = (body, ok = true) => ({ ok, status: ok ? 200 : 503, json: async () => body });
const service = (forSky, forSea) => async (url) => {
  const body = url.includes("marine") ? forSea : forSky;
  if (body instanceof Error) throw body;
  return reply(body);
};

test("a complete answer is read as it is", () => {
  const read = readSky(sky());
  assert.equal(read.temperature, 26.4);
  assert.equal(read.cloud, 0.25);
  assert.equal(read.visibility, 20);
  assert.equal(read.day, true);
  assert.equal(read.next.length, 6);
  assert.equal(read.sunset, midnight + 18 * HOUR);
});

test("a missing or impossible number never becomes a reading", () => {
  for (const wrong of [{ temperature_2m: null }, { temperature_2m: 400 }, { temperature_2m: "26" }, { temperature_2m: NaN }, { weather_code: 12 }, { weather_code: null }, { time: "yesterday" }, { time: undefined }]) {
    assert.equal(readSky(sky(wrong)), null, JSON.stringify(wrong));
  }
  for (const nothing of [null, undefined, {}, { current: null }, "<html>"]) assert.equal(readSky(nothing), null);
  const partly = readSky(sky({ wind_speed_10m: 999, visibility: null, relative_humidity_2m: -3, apparent_temperature: "warm" }));
  assert.deepEqual([partly.wind, partly.visibility, partly.humidity, partly.feels], [null, null, null, null]);
  assert.equal(readSky(sky({}, { hourly: undefined, daily: undefined })).next.length, 0);
});

test("the sea level is read between two hours, with its next turn", () => {
  const read = readTide(sea(), NOW), h = (NOW - midnight) / HOUR;
  assert.ok(Math.abs(read.now - 0.5 * Math.sin((h / 12.4) * 2 * Math.PI)) < 0.02);
  assert.equal(read.rising, false);
  assert.equal(read.turn.kind, "low");
  assert.ok(Math.abs(read.turn.at - (midnight + 21.7 * HOUR)) < 10 * MINUTE, new Date(read.turn.at).toISOString());
});

test("a hole in the sea level, or a level outside the possible, is no reading at all", () => {
  assert.equal(readTide(sea((h) => (h === 18 ? null : 0.2)), NOW), null);
  assert.equal(readTide(sea((h) => (h === 17 ? 40 : 0.2)), NOW), null);
  assert.equal(readTide(sea(), NOW + 60 * HOUR), null, "after the end of the series");
  for (const nothing of [null, {}, { hourly: {} }]) assert.equal(readTide(nothing, NOW), null);
});

test("the request names the city and says nothing about the person", async () => {
  const asked = [];
  await loadWeather({ now: NOW, request: async (url, options) => (asked.push([url, options]), reply(url.includes("marine") ? sea() : sky())) });
  assert.equal(asked.length, 2);
  const places = asked.map(([url]) => new URL(url).searchParams).map((q) => `${q.get("latitude")},${q.get("longitude")}`);
  assert.deepEqual(places, ["12.97,77.59", "12.85,74.75"]);
  for (const [url, options] of asked) {
    assert.match(url, /^https:\/\/(marine-)?api\.open-meteo\.com\/v1\//);
    assert.deepEqual([options.credentials, options.referrerPolicy, options.headers, options.body], ["omit", "no-referrer", undefined, undefined]);
  }
});

test("asked again within 15 minutes it answers from memory; after that it asks once more", async () => {
  let calls = 0;
  const request = async (url) => ((calls += 1), reply(url.includes("marine") ? sea() : sky()));
  await loadWeather({ now: NOW, request });
  await loadWeather({ now: NOW + 14 * MINUTE, request });
  assert.equal(calls, 2);
  await loadWeather({ now: NOW + 16 * MINUTE, request });
  assert.equal(calls, 4);
});

test("when the service fails, the last good reading is shown as old, and after three hours not at all", async () => {
  await loadWeather({ now: NOW, request: service(sky(), sea()) });
  const failing = service(new Error("offline"), new Error("offline"));
  const old = await loadWeather({ now: NOW + 40 * MINUTE, request: failing });
  assert.equal(old.stale, true);
  assert.equal(old.sky.temperature, 26.4);
  assert.equal(await loadWeather({ now: NOW + TOO_OLD + MINUTE, request: failing }), null);
});

test("an answer that is already too old, a refusal, or only the sea is no weather", async () => {
  assert.equal(await loadWeather({ now: NOW + 4 * HOUR, request: service(sky(), sea()) }), null);
  assert.equal(await loadWeather({ now: NOW, request: async () => reply({}, false) }), null);
  assert.equal(await loadWeather({ now: NOW, request: service(new Error("x"), sea()) }), null);
  const withoutSea = await loadWeather({ now: NOW, request: service(sky(), new Error("x")) });
  assert.equal(withoutSea.tide, null, "the weather still counts without the sea");
});

test("the switch in Settings forgets what was kept", async () => {
  assert.equal(weatherAllowed(), true);
  await loadWeather({ now: NOW, request: service(sky(), sea()) });
  allowWeather(false);
  assert.equal(weatherAllowed(), false);
  assert.equal(sessionStorage.getItem("vigiliaWeatherNow"), null);
  allowWeather(true);
  assert.equal(weatherAllowed(), true);
});

test("advice names what matters most first", () => {
  const advice = (current, more) => weatherAdvice(readSky(sky(current, more)), NOW);
  assert.deepEqual(advice({}), ["fair"]);
  assert.equal(advice({ weather_code: 95, precipitation: 9 })[0], "thunder");
  assert.equal(advice({ weather_code: 65, precipitation: 6 })[0], "heavyRain");
  assert.ok(advice({ visibility: 300 }).includes("fog"));
  assert.ok(advice({ apparent_temperature: 40 }).includes("heat"));
  assert.ok(advice({ is_day: 0 }).includes("dark"));
  assert.deepEqual(weatherAdvice(null, NOW), [], "no reading, no advice");
});

test("every weather code has words and a sign", () => {
  for (const code of [0, 1, 2, 3, 45, 48, 51, 55, 61, 63, 65, 80, 81, 82, 95, 96, 99]) {
    assert.ok(weatherWords(code), `code ${code}`);
    assert.match(weatherSign(code), /^(Sun|Cloud|Mist|Drop|Bolt)$/);
  }
  assert.equal(weatherSign(0, false), "Moon");
  assert.equal(weatherWords(12), null);
});
