// What the overview shows and the companion says: complete, honest about gaps, in both languages.

import { test } from "node:test";
import assert from "node:assert/strict";

import { TOPICS, answer, clock, factRows, readingAge, walkingAdvice } from "../src/companion/facts.js";

const MINUTE = 60000, HOUR = 60 * MINUTE;
const NOW = Date.parse("2026-12-26T16:40:00+05:30");
const SKY = { at: NOW - 10 * MINUTE, temperature: 26.4, code: 2, feels: 28.3, humidity: 61, rain: 0, cloud: 0.4, wind: 3, windFrom: 90, visibility: 20, day: true, next: [1, 2, 3].map((h) => ({ at: NOW + h * HOUR, chance: 10 * h + 15, rain: 0, code: 2, temperature: 25 })), sunset: NOW + 1.35 * HOUR, sunrise: null };
const LIVE = { got: NOW, stale: false, sky: SKY, tide: { now: -0.31, rising: true, turn: { kind: "high", at: NOW + 3 * HOUR, level: 0.4 }, wave: 0.6, place: "Mangaluru", at: NOW } };
const KANNADA = /[ಀ-೿]/;
const value = (rows, id) => rows.find((r) => r.id === id).value;

test("the same rows, in the same order, whatever is known", () => {
  const ids = ["weather", "rain", "wind", "light", "sea", "contacts", "connection"];
  for (const lang of ["en", "kn"]) {
    for (const state of [{ live: LIVE, contacts: { accepted: 2, pending: 1 } }, { live: null, contacts: null, online: false }, { live: undefined }, { live: null, allowed: false }]) {
      const rows = factRows({ now: NOW, ...state }, lang);
      assert.deepEqual(rows.map((r) => r.id), ids);
      for (const row of rows) {
        assert.ok(row.label && row.value, `${lang} ${row.id}`);
        assert.doesNotMatch(`${row.value} ${row.note}`, /undefined|null|NaN|\[object/);
        if (lang === "kn") assert.match(row.label, KANNADA);
      }
    }
  }
});

test("without a reading there is no number, only the reason", () => {
  const missing = factRows({ live: null, contacts: null, now: NOW });
  for (const id of ["weather", "rain", "wind", "sea", "contacts"]) assert.equal(value(missing, id), "Not available right now");
  assert.equal(value(factRows({ live: undefined, now: NOW }), "weather"), "Loading…");
  assert.equal(value(factRows({ live: null, allowed: false, now: NOW }), "sea"), "Switched off in Settings");
  assert.equal(value(factRows({ live: { ...LIVE, tide: null }, now: NOW }), "sea"), "Not available right now");
  assert.match(value(factRows({ live: LIVE, now: NOW }), "weather"), /^26 °C, partly cloudy$/);
  assert.match(value(factRows({ live: LIVE, now: NOW }), "sea"), /^−0\.31 m, rising$/);
});

test("the sea level always says that it is a model value and not for boats", () => {
  assert.match(factRows({ live: LIVE, now: NOW }).find((r) => r.id === "sea").note, /model value\. Not for boats/);
  assert.match(answer("sea", { live: LIVE, now: NOW }), /model value\. Do not use it for boats/);
  assert.match(answer("sea", { live: LIVE, now: NOW }, "kn"), /ಮಾದರಿಯ ಅಂದಾಜು/);
});

test("offline it says that 112 still works", () => {
  const row = factRows({ live: null, online: false, now: NOW }).find((r) => r.id === "connection");
  assert.equal(row.value, "Offline");
  assert.match(row.note, /112/);
  assert.match(answer("now", { online: false, now: NOW }), /^Offline\. Call 112 works without internet\./);
});

test("daylight needs no network, and night is called night", () => {
  assert.match(value(factRows({ live: null, now: NOW }), "light"), /^Sunset at 6:0\d pm$/);
  const night = Date.parse("2026-12-26T21:30:00+05:30");
  assert.match(value(factRows({ live: null, now: night }), "light"), /^Dark\. Sunrise at 6:\d\d am$/);
  assert.deepEqual(walkingAdvice(null, night), { care: null, lines: ["It is dark. Choose lit streets, and keep your phone charged."] });
});

test("the walk signal: fine, care or wait, and dark when nothing is known", () => {
  const with_ = (change) => walkingAdvice({ ...LIVE, sky: { ...SKY, ...change } }, NOW).care;
  assert.equal(with_({}), "fine");
  assert.equal(with_({ code: 61, rain: 1 }), "care");
  assert.equal(with_({ code: 95 }), "wait");
  assert.equal(with_({ code: 65, rain: 8 }), "wait");
  assert.equal(walkingAdvice(null, NOW).care, null);
});

test("an old reading says how old it is", () => {
  assert.equal(readingAge(LIVE), "Updated 4:30 pm");
  assert.match(readingAge({ ...LIVE, stale: true }), /^From 4:30 pm\. No newer/);
  assert.match(answer("weather", { live: { ...LIVE, stale: true }, now: NOW }), /This reading is from 4:30 pm\.$/);
  assert.equal(readingAge(null), "");
});

test("the companion answers every topic in both languages, and nothing else", () => {
  for (const lang of ["en", "kn"]) {
    for (const topic of TOPICS) {
      for (const state of [{ live: LIVE, contacts: { accepted: 1, pending: 0 } }, {}, { allowed: false }]) {
        const said = answer(topic, { now: NOW, ...state }, lang);
        assert.ok(said.length > 10, `${lang} ${topic}`);
        assert.doesNotMatch(said, /undefined|null|NaN|\.\./);
        if (lang === "kn") assert.match(said, KANNADA);
      }
    }
  }
  assert.equal(answer("lottery numbers", { live: LIVE, now: NOW }), "");
  assert.doesNotMatch(answer("weather", { now: NOW }), /\d/, "no reading, no number");
  assert.match(answer("now", { live: LIVE, alerts: 2, now: NOW }), /^2 help requests are waiting\. Open Contacts\./);
});

test("clock times are India's, in either language", () => {
  assert.equal(clock(Date.parse("2026-12-26T00:05:00+05:30")), "12:05 am");
  assert.equal(clock(Date.parse("2026-12-26T12:00:00+05:30")), "12:00 pm");
  assert.equal(clock(Date.parse("2026-12-26T18:01:00+05:30"), "kn"), "ಸಂಜೆ 6:01");
});
