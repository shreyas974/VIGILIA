// What a journey shows, plans and keeps.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

import { ConcernMonitor, rulesFromJson } from "../src/forecast/concern.js";
import { MEASURED, modelRows } from "../src/model-report.js";
import { lightingText, oneOfEach, plan, readMap } from "../src/route/planner.js";
import { record } from "../src/session/collect.js";
import { insightHtml, linePath } from "../src/ui/insight.js";
import { reasons, reliabilityText, sensorRows } from "../src/ui/journey.js";

const json = (path) => JSON.parse(readFileSync(new URL(`../../docs/models/${path}`, import.meta.url), "utf8"));
const rules = rulesFromJson(json("browser/concern_rules_v1.json"));

test("without any sensor the page says so, and never that all is well", () => {
  const concern = new ConcernMonitor({ rules }).update(5, { sound: { available: false } });
  assert.match(reasons(concern)[0], /No sensor/);
  assert.match(reliabilityText(concern), /Unknown/);
  for (const row of sensorRows(concern, {})) assert.equal(row.on, false, row.name);
});

test("a gap in the readings is a gap in the line, not a zero", () => {
  const rows = [0, 5, 10, 15, 20].map((t) => ({ t, v: t === 10 ? null : 1 }));
  assert.equal(linePath(rows, (r) => r.v, 20, 0, 100, 2).match(/M/g).length, 2);
  const trace = rows.map(({ t }) => ({ t, state: "routine", signs: [], sound: null, body: null, speed: null, metres: null, reliability: "none" }));
  assert.equal(insightHtml(trace).match(/Data unavailable/g).length, 3);
});

test("the measured numbers on the pages are those in the model files", () => {
  const short = json("short_forecast_v1.json").results.stop, sound = json("sound_v1.json").development.validation.expert;
  assert.deepEqual(MEASURED.stop.ap, [10, 30, 60].map((h) => +short[h].average_precision.estimate.toFixed(3)));
  assert.deepEqual(MEASURED.stop.base, [10, 30, 60].map((h) => +short[h].base_rate.toFixed(3)));
  assert.equal(MEASURED.sound.auprc, +sound.auprc.toFixed(3));
  assert.ok(modelRows().some((m) => /Not validated for danger/.test(m.state)));
});

test("lighting is told as what the map knows, and never as a working lamp", () => {
  assert.match(lightingText({ lit: { yes: 10, no: 0, unknown: 990 }, lengthM: 1000 }), /almost no information/);
  assert.match(lightingText({ lit: { yes: 400, no: 0, unknown: 600 }, lengthM: 1000 }), /40% of the way; unknown: 60%.*cannot tell/);
});

test("two stops of one name on both sides of a road are one place to choose", () => {
  const stop = (lat, k = "bus") => ({ k, n: "Richmond Circle", lat, lon: 77.6 });
  assert.equal(oneOfEach([stop(12.96), stop(12.9605), stop(12.99), stop(12.96, "metro")]).length, 3);
});

const file = new URL("../models/bengaluru_walk.bin.gz", import.meta.url);
test("a walking route starts and ends where it was asked to, and accounts for its whole length", { skip: !existsSync(file) && "run npm run build first" }, () => {
  const raw = gunzipSync(readFileSync(file)), map = readMap(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  const from = [12.9716, 77.5946], to = [12.963, 77.6035], route = plan(map, from, to);
  const metres = ([a, b], [c, d]) => Math.hypot(c - a, (d - b) * 0.9745) * 111_320;
  assert.ok(metres(route.points[0], from) < 150 && metres(route.points.at(-1), to) < 150);
  assert.ok(route.lengthM >= metres(from, to) * 0.9 && route.lengthM < 3500, String(route.lengthM));
  assert.ok(Math.abs(route.lit.yes + route.lit.no + route.lit.unknown - route.lengthM) < 5);
  assert.equal(plan(map, from, [28.6, 77.2]).reason, "far", "Delhi is not on this map");
});

test("a research record holds no position, no sound and no name", () => {
  const trace = [{ t: 5, state: "routine", signs: [], body: "walking", speed: 1.2, metres: 4, sound: -2, reliability: "good", next: null }, { t: 10, state: "check", signs: ["stop"], body: "still", speed: 0, metres: 4, sound: -2, reliability: "good", next: null }];
  const made = record({ agreement: { id: "p-1", version: 1, agreedAt: "2026-12-26T00:00:00Z" }, sessionId: "s", startedAt: 0, trace, answers: { travel: "walk", checkInUseful: "no" } });
  assert.deepEqual(Object.keys(made.rows[0]).sort(), ["movement", "quality", "routeM", "sound", "speed", "t"]);
  assert.deepEqual(made.checkIns, [{ t: 10, signs: ["stop"] }]);
  assert.doesNotMatch(JSON.stringify(made), /"(lat|lon|name|email|danger)"/);
});
