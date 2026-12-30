// Research Mode (/study): the pure parts on made-up inputs, the privacy check on exported files, and Kannada.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { KN, KN_PATTERNS } from "../src/i18n-kn.js";
import {
  ACTIVITIES, AREAS, ENVIRONMENTS, LEVELS, RouteTrack, SCENARIOS, SoundLevels, assertExportable, bearing, checkInTimes, distanceToPath,
  gapShare, haversine, motionFeatures, participantId, period, quality, questionnaire, rate, seeded, sessionFile, shuffle, wardOf,
} from "../src/research/fieldwork.js";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");

test("the plan has 12 activities with written ground truth, 20 scenarios, 5 levels and 20 candidate areas", () => {
  assert.equal(ACTIVITIES.length, 12);
  for (const a of ACTIVITIES) assert.ok(a.truth.length > 20 && ["ordinary", "unusual-benign", "rehearsal"].includes(a.kind), a.id);
  assert.deepEqual(ACTIVITIES.filter((a) => a.kind === "rehearsal").map((a) => a.id), ["A11", "A12"]);
  assert.equal(SCENARIOS.length, 20);
  assert.equal(new Set(SCENARIOS.map((s) => s.id)).size, 20);
  assert.equal(LEVELS.length, 5);
  assert.match(LEVELS[4], /explicit human confirmation/);
  assert.equal(Object.values(AREAS).flat().length, 20);
  assert.ok(!ACTIVITIES.some((a) => /danger|attack|assault|chase|fall/i.test(a.name)), "no activity stages danger");
});

test("participant codes are random and carry nothing about the person", () => {
  const code = participantId(() => new Uint8Array([0, 1, 2, 3, 4, 5]));
  assert.match(code, /^P-[A-Z2-9]{6}$/);
  assert.equal(code, "P-ABCDEF");
  const many = new Set(Array.from({ length: 200 }, () => participantId()));
  assert.equal(many.size, 200);
});

test("study hours are morning, afternoon and early evening only", () => {
  const at = (h) => period(new Date(2027, 0, 5, h, 30));
  assert.deepEqual([at(7), at(13), at(17), at(20), at(2)], ["morning", "afternoon", "early-evening", "outside-study-hours", "outside-study-hours"]);
});

test("a seeded shuffle repeats and keeps every scenario once", () => {
  const ids = SCENARIOS.map((s) => s.id);
  const a = shuffle(ids, seeded(42)), b = shuffle(ids, seeded(42));
  assert.deepEqual(a, b);
  assert.deepEqual([...a].sort(), ids);
  assert.notDeepEqual(a, ids);
});

test("check-in times keep 2 minutes from either end and 90 s apart", () => {
  for (let seed = 1; seed < 50; seed++) {
    const times = checkInTimes(15, 3, seeded(seed));
    assert.ok(times.length >= 1);
    assert.ok(times.every((t) => t >= 120 && t <= 15 * 60 - 120), String(times));
    for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= 90 || times.length === 1);
  }
  assert.deepEqual(checkInTimes(3, 2, seeded(1)), [], "too short a journey gets no check-in");
  assert.deepEqual(checkInTimes(15, 0), []);
});

test("rate and gaps: a missing sensor is a gap, not a zero", () => {
  const t = Array.from({ length: 500 }, (_, i) => i / 50);
  assert.equal(Math.round(rate(t)), 50);
  assert.equal(gapShare(t, 0, 10, 0.5), 0 + (10 - t.at(-1)) / 10);
  const holed = [...t.filter((x) => x < 4), ...t.filter((x) => x >= 6)];
  assert.ok(Math.abs(gapShare(holed, 0, 10, 0.5) - 0.2) < 0.01);
  assert.equal(gapShare([], 0, 10), 1);
});

test("movement features: stillness, cadence from steps, turning", () => {
  const still = Array.from({ length: 250 }, (_, i) => [i / 50, 0.01 * Math.sin(i), 9.81, 0.02, 0.5, 0.2, 0.1]);
  const f = motionFeatures(still);
  assert.ok(f.still && f.cadence === 0 && Math.abs(f.accMag - 9.81) < 0.05);
  // about 2 steps a second for 10 s
  const walk = Array.from({ length: 500 }, (_, i) => [i / 50, 0, 9.81 + 3 * Math.sin(2 * Math.PI * 2 * (i / 50)), 0, 20, 10, 5]);
  const w = motionFeatures(walk);
  assert.ok(!w.still);
  assert.ok(w.cadence > 100 && w.cadence < 140, String(w.cadence));
  assert.equal(motionFeatures(still.slice(0, 5)), null);
});

test("route geometry: distance, bearing and distance from a path", () => {
  const a = { lat: 12.9716, lon: 77.5946 }, north = { lat: 12.9806, lon: 77.5946 };
  assert.ok(Math.abs(haversine(a, north) - 1000.8) < 2);
  assert.ok(Math.abs(bearing(a, north)) < 0.01);
  const path = [a, north];
  const east = { lat: 12.9761, lon: 77.5946 + 0.0005 };
  assert.ok(Math.abs(distanceToPath(east, path) - 54.2) < 1.5);
  assert.equal(distanceToPath(east, null), null);
});

test("route rows leave the positions out and handle weak fixes", () => {
  const usual = [{ lat: 13.0, lon: 77.6 }, { lat: 13.001, lon: 77.6 }];
  const track = new RouteTrack(usual);
  const rows = [
    track.add({ t: 0, lat: 13.0, lon: 77.6, accuracy: 6 }),
    track.add({ t: 10, lat: 13.0001, lon: 77.6, accuracy: 6 }),
    track.add({ t: 20, lat: 13.0001, lon: 77.6, accuracy: 120 }), // weak: not used for distance
    track.add({ t: 30, lat: 13.0002, lon: 77.6003, accuracy: 6 }),
  ];
  for (const r of rows) {
    assert.ok(!("lat" in r) && !("lon" in r));
    assert.doesNotThrow(() => assertExportable(r));
  }
  assert.equal(rows[2].reliable, false);
  assert.equal(rows[2].routeM, null);
  assert.ok(rows[1].stepM > 10 && rows[1].stepM < 12);
  assert.ok(rows[3].routeM > 30 && rows[3].routeM < 34, String(rows[3].routeM));
  assert.equal(new RouteTrack().add({ t: 0, lat: 13, lon: 77.6, accuracy: 5 }).routeM, null, "no usual route: unknown, not zero");
});

test("sound levels: a background level and sudden changes, no audio", () => {
  const s = new SoundLevels();
  let row;
  for (let i = 0; i < 20; i++) row = s.add(i / 2, -50);
  assert.equal(row.sudden, false);
  row = s.add(10, -30);
  assert.equal(row.sudden, true);
  assert.deepEqual(Object.keys(row).sort(), ["db", "floorDb", "sudden", "t"]);
});

test("quality scores what is there and marks what is missing", () => {
  const t = Array.from({ length: 50 * 60 }, (_, i) => i / 50);
  const full = quality({ durationS: 60, movement: { t }, route: Array.from({ length: 60 }, (_, i) => ({ t: i, reliable: true, accuracyM: 6 })), sound: Array.from({ length: 120 }, (_, i) => ({ t: i / 2 })) });
  assert.ok(full.score > 0.95, JSON.stringify(full));
  const noSound = quality({ durationS: 60, movement: { t }, route: [], sound: [] });
  assert.equal(noSound.soundCover, 0);
  assert.equal(noSound.gpsFixes, 0);
  assert.ok(noSound.score < 0.4);
});

test("the ward comes from the real GBA ward map", () => {
  const geo = JSON.parse(readFileSync(join(web, "models/citymap/boundaries.geojson"), "utf8"));
  const found = wardOf({ lat: 13.1007, lon: 77.5963 }, geo);
  assert.equal(found.corporation, "Bengaluru North City Corporation");
  assert.ok(found.wardName && found.ward);
  assert.equal(wardOf({ lat: 15.0, lon: 75.0 }, geo), null);
});

test("nothing that locates or names a person can be exported", () => {
  for (const bad of [{ lat: 1 }, { route: [{ t: 1, lon: 77 }] }, { audio: [1, 2] }, { note: { email: "x" } }, { a: [{ samples: [] }] }]) {
    assert.throws(() => assertExportable(bad), /Not exported/);
  }
  assert.ok(assertExportable({ session: "P-X", ward: { corporation: "C", ward: "3", wardName: "W" }, route: [{ t: 1, routeM: 3 }] }));
  assert.throws(() => sessionFile({ session: "s" }, { movement: { t: [1, 0.5] } }), /out of order/);
  assert.equal(sessionFile({ session: "s" }, { movement: { t: [0, 1] } }).schema, "vigilia-fieldwork-1");
});

test("the questionnaire takes choices only and a short note", () => {
  const ok = questionnaire({ comfort: 4, outcome: "ordinary", unneededCheckIns: "some", satisfaction: 3, carried: "pocket", note: "x".repeat(500) });
  assert.equal(ok.note.length, 300);
  assert.throws(() => questionnaire({ comfort: 6, outcome: "ordinary", unneededCheckIns: "none", satisfaction: 3, carried: "bag" }), /1 to 5/);
  assert.throws(() => questionnaire({ comfort: 3, outcome: "danger", unneededCheckIns: "none", satisfaction: 3, carried: "bag" }), /what happened/);
});

test("the study page has no login, keeps 112 in reach, and has a stop button", () => {
  const html = readFileSync(join(web, "study.html"), "utf8");
  const js = readFileSync(join(web, "src/pages/study.js"), "utf8").replace(/^\s*\/\/.*$/gm, "");
  assert.match(html, /href="tel:112"/);
  assert.match(html, /id="stop"[^>]*>Stop recording</);
  assert.doesNotMatch(js, /firebase|backend\.js|fetch\("http/i, "nothing leaves the phone");
  assert.match(js, /sent = false/);
});

test("every text of the study page has Kannada", () => {
  const known = (s) => s in KN || KN_PATTERNS.some(([p]) => p.test(s));
  const html = readFileSync(join(web, "study.html"), "utf8").replace(/<(script|style)[\s\S]*?<\/\1>/g, "").replace(/<!--[\s\S]*?-->/g, "");
  const strings = new Set();
  for (const m of html.matchAll(/>([^<>]+)</g)) {
    const s = m[1].replace(/\s+/g, " ").trim();
    if (/[a-z]{3}/i.test(s) && !/^(English|VIGILIA)$/.test(s)) strings.add(s);
  }
  const js = readFileSync(join(web, "src/pages/study.js"), "utf8");
  for (const m of js.matchAll(/\b(?:t|say)\((?:"#[\w-]+", )?"([^"]+)"\)/g)) strings.add(m[1]);
  for (const a of ACTIVITIES) strings.add(a.name).add(a.truth);
  for (const s of SCENARIOS) strings.add(s.name);
  for (const l of LEVELS) strings.add(l);
  for (const [, l] of ENVIRONMENTS) strings.add(l);
  const missing = [...strings].filter((s) => !known(s));
  assert.deepEqual(missing, []);
});
