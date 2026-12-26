// The sun and the moon over Bengaluru: worked out on the device, compared with published times.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { at, moonAt, skyPhase, sunAt, sunTimes } from "../src/environment/sun.js";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const HOUR = 3600000;
const india = (text) => new Date(`${text}+05:30`);

test("sunrise and sunset agree with the almanac to within four minutes", () => {
  const known = [["2026-03-20", "06:25", "18:31"], ["2026-06-21", "05:54", "18:48"], ["2026-09-23", "06:09", "18:16"], ["2026-12-21", "06:37", "17:58"]];
  for (const [day, rise, set] of known) {
    const { sunrise, sunset } = sunTimes(india(`${day}T12:00:00`));
    assert.ok(Math.abs(sunrise - india(`${day}T${rise}:00`)) < 4 * 60000, `${day} sunrise ${sunrise.toISOString()}`);
    assert.ok(Math.abs(sunset - india(`${day}T${set}:00`)) < 4 * 60000, `${day} sunset ${sunset.toISOString()}`);
  }
});

test("the day is India's day, whatever the clock of the device says", () => {
  const late = india("2026-12-26T23:50:00"), early = india("2026-12-26T00:10:00");
  assert.equal(+sunTimes(late).sunset, +sunTimes(early).sunset);
  assert.equal(+at(late, 21), +india("2026-12-26T21:00:00"));
});

test("the moon is full and new when it should be", () => {
  assert.ok(moonAt(new Date("2026-12-24T01:28:00Z")).lit > 0.985);
  assert.ok(moonAt(new Date("2026-12-09T00:52:00Z")).lit < 0.015);
  assert.equal(moonAt(new Date("2026-12-16T00:00:00Z")).growing, true);
  assert.equal(moonAt(new Date("2026-12-30T00:00:00Z")).growing, false);
});

test("the first paint knows the same sun as the scene: transitions.js and sun.js agree all year", () => {
  const code = readFileSync(join(web, "src/ui/transitions.js"), "utf8");
  const [, body] = code.match(/const sunHeight = \(ms\) => \{([\s\S]*?)\n {2}\};/);
  const early = new Function("ms", body);
  for (let ms = Date.UTC(2026, 0, 1); ms < Date.UTC(2027, 0, 1); ms += 7.3 * HOUR) assert.ok(Math.abs(early(ms) - sunAt(ms).altitude) < 0.001, new Date(ms).toISOString());
  const [, day, gold] = code.match(/height > (\d+) \? "day" : height > -(\d+) \? "gold" : "night"/);
  assert.equal(skyPhase(+day + 0.1), "day");
  assert.equal(skyPhase(+day - 0.1), "gold");
  assert.equal(skyPhase(-gold + 0.1), "gold");
  assert.equal(skyPhase(-gold - 0.1), "night");
});
