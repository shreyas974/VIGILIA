// What a journey shows, plans and keeps.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

import { ConcernMonitorV2, rulesV2FromJson } from "../src/forecast/concern-v2.js";
import { MEASURED, modelRows } from "../src/model-report.js";
import { lightingText, oneOfEach, plan, readMap } from "../src/route/planner.js";
import { record } from "../src/session/collect.js";
import { insightHtml, linePath } from "../src/ui/insight.js";
import { LEVELS, STEP_TEXT, confidenceText, contactStates, hintText, historyRows, lastJourney, reasons, sensorRows, spokenQuestion, trendText, whyLevel } from "../src/ui/journey.js";
import { Decision } from "../src/session/decision.js";

const json = (path) => JSON.parse(readFileSync(new URL(`../../docs/models/${path}`, import.meta.url), "utf8"));
const rules = rulesV2FromJson(json("browser/concern_rules_v2.json"));

test("without any sensor the page says so, and never that all is well", () => {
  const concern = new ConcernMonitorV2({ rules }).update(5, { sound: { available: false } });
  assert.match(reasons(concern)[0], /No sensor/);
  assert.equal(confidenceText(concern.confidence).name, "Low");
  assert.equal(trendText(concern.trend)[0], "Unknown");
  for (const row of sensorRows(concern, {})) assert.equal(row.on, false, row.name);
});

test("a gap in the readings is a gap in the line, not a zero", () => {
  const rows = [0, 5, 10, 15, 20].map((t) => ({ t, v: t === 10 ? null : 1 }));
  assert.equal(linePath(rows, (r) => r.v, 20, 0, 100, 2).match(/M/g).length, 2);
  const trace = rows.map(({ t }) => ({ t, state: "routine", signs: [], sound: null, body: null, speed: null, metres: null, reliability: "none" }));
  assert.equal(insightHtml(trace).match(/Data unavailable/g).length, 3);
});

test("a journey saved before the five levels still opens", () => {
  const old = { at: "2026-12-20T18:00:00Z", mode: "walk", minutes: 1, checks: 0, trace: [0, 5].map((t) => ({ t, state: "check", signs: ["route"], sound: null, body: null, speed: 1, metres: 300, reliability: "limited", next: null })), steps: [{ timeS: 0, state: 0, because: "start" }] };
  const storage = { getItem: () => JSON.stringify(old) };
  const html = insightHtml(lastJourney.read(storage).trace);
  assert.match(html, /Concern level/);
  assert.doesNotMatch(html, /What VIGILIA did|undefined|null/, "levels are shown that were never recorded");
  assert.match(insightHtml(old.trace.map((r) => ({ ...r, level: 2 }))), /What VIGILIA did/);
});

/** A concern as the monitor gives it, with only what matters here changed. */
const seen = (more) => ({ state: "check", ask: true, askForS: 20, causes: 2, because: "together", metres: 300, signs: [{ kind: "route", strength: 1, forS: 90 }, { kind: "running", strength: 1, forS: 20 }], trend: { is: "steady", why: null }, confidence: { level: "high", why: [] }, sequence: { pattern: ["route", "running"], steps: [{ kind: "route", atS: 10 }, { kind: "running", atS: 80 }] }, ...more });

test("the words never claim a fall, a danger or a safe place, nor a chance in percent", () => {
  const patterns = [["route", "running", "sudden"], ["running", "sound", "sudden"], ["sound", "running", "sudden"], ["running", "sudden"], ["route", "running"], null];
  const words = [
    ...patterns.flatMap((pattern) => reasons(seen({ sequence: { pattern, steps: [] }, signs: ["sound", "running", "sudden", "stop", "vehicle", "route"].map((kind) => ({ kind, strength: 1, forS: 60 })) }))),
    ...Object.values(LEVELS).flat(), ...STEP_TEXT.flat(),
    ...["yes", "no"].map((_, i) => hintText({ kind: "unlit", metres: i ? null : 120 })), hintText({ kind: "route" }), hintText({ kind: "place", place: { kind: "hospital", metres: 300 } }),
  ].join(" ");
  assert.doesNotMatch(words, /\bfall|\bfell|danger|\bsafe|%/i);
});

test("the spoken question is made from what was noticed, in its order", () => {
  assert.equal(spokenQuestion(seen()), "You left your route and started running. Are you okay?");
  assert.equal(spokenQuestion(seen({ signs: [{ kind: "sudden", strength: 1, forS: 15 }], sequence: { pattern: ["running", "sound", "sudden"], steps: [{ kind: "running", atS: 0 }, { kind: "sound", atS: 20 }, { kind: "sudden", atS: 40 }] } })), "You stopped suddenly after running. I heard a sound like distress. Are you okay?");
  assert.equal(spokenQuestion(seen({ signs: [], sequence: { pattern: null, steps: [] } })), "Are you okay?");
});

test("every level says why it is that one and why not the next", () => {
  const d = new Decision();
  const say = (concern) => whyLevel(d.explain(concern));
  const calm = seen({ ask: false, signs: [], state: "routine" });
  d.update(5, calm);
  assert.match(say(calm).why, /Nothing unusual/);
  d.asked(10);
  assert.match(say(seen()).why, /different causes/);
  assert.match(say(seen()).next, /after \d+ s and the signs are still there/);
  assert.match(say(calm).next, /Silence alone never/);
  d.options(12);
  assert.match(say(seen()).next, /until you press/);
  d.confirm(20);
  assert.match(say(seen()).next, /never calls 112 by itself/);
  for (const row of historyRows(d.history)) assert.ok(row.why && row.level, JSON.stringify(row));
});

test("offered, sent, seen and failed are told apart", () => {
  const on = (state, seenBy = 0) => contactStates(state, seenBy).filter((r) => r.on).map((r) => r.id);
  assert.deepEqual(contactStates({ help: "offered", level: 2, open: false, requested: false }), []);
  assert.deepEqual(on({ help: "offered", level: 3, open: true, requested: false }), ["offered"]);
  assert.deepEqual(on({ help: "sending", level: 3, open: false, requested: true }), []);
  assert.deepEqual(on({ help: "sent", level: 3, open: false, requested: true }), ["sent"]);
  assert.deepEqual(on({ help: "seen", level: 3, open: false, requested: true }, 2), ["sent", "seen"]);
  assert.deepEqual(on({ help: "failed", level: 4, open: false, requested: true }), ["failed"]);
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
  assert.deepEqual(Object.keys(made.rows[0]).sort(), ["dark", "gpsM", "missing", "movement", "quality", "routeM", "sound", "speed", "t"]);
  assert.deepEqual(made.checkIns, [{ t: 10, signs: ["stop"] }]);
  // GPS precision is one number of metres and darkness a yes or no: neither can hold where the person was
  assert.deepEqual([made.rows[0].gpsM, made.rows[0].dark, made.rows[0].missing], [null, null, []]);
  const gaps = record({ agreement: { id: "p-1", version: 1, agreedAt: "2026-12-26T00:00:00Z" }, sessionId: "s", startedAt: 0, trace: [{ t: 5, body: null, speed: null, metres: null, sound: null, reliability: "none", gpsM: 31.4, dark: true }], answers: {} });
  assert.deepEqual(gaps.rows[0].missing, ["motion", "location", "route", "sound"]);
  assert.equal(gaps.rows[0].speed, null, "a gap is never filled with a zero");
  assert.doesNotMatch(JSON.stringify(made), /"(lat|lon|name|email|danger)"/);
});
