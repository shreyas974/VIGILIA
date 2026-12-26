// The session charts (web/src/ui/charts.js): words that can be read on a phone, and an axis that
// still makes sense at the end of the longest session.

import { test } from "node:test";
import assert from "node:assert/strict";

import { engineChart, minuteMarks } from "../src/ui/charts.js";
import { aheadChart, causes, signalRows, stepList, timesWords } from "../src/ui/signals.js";
import { KN, KN_PATTERNS } from "../src/i18n-kn.js";
import { LIVE_MAX_S } from "../src/session/live.js";

const decision = (timeS, extra = {}) => ({
  timeS, logOdds: -6, pLow: 0.0005, pHigh: 0.02, actions: [],
  update: { sessionEnd: null, experts: { sound: { available: true, llr: 0 } } }, ...extra,
});
const config = { baseLogOdds: -8, thresholds: { l1: -3, l2: 1 } };
const session = (lengthS) => Array.from({ length: Math.floor(lengthS / 5) }, (_, i) => decision((i + 1) * 5)); // the engine decides every 5 s

test("minute marks are round and never touch, from the first minutes to the 3-hour limit", () => {
  for (const width of [290, 324, 480, 640, 960]) {
    for (const maxS of [480, 600, 1800, 3600, LIVE_MAX_S]) {
      const marks = minuteMarks(maxS, width);
      assert.equal(marks[0], 0);
      assert.ok(marks.length >= 2, `${maxS} s at ${width} px has an axis`);
      const room = ((width - 68) * (marks[1] - marks[0]) * 60) / maxS;
      const widest = `${marks.at(-1)} min`.length * 7.3; // 12 px monospace
      assert.ok(room > widest + 8, `${maxS} s at ${width} px: ${Math.round(room)} px for ${Math.round(widest)} px of text`);
    }
  }
});

test("a chart is drawn at the size of its box, so its 12 px words stay 12 px", () => {
  assert.match(engineChart(session(600), config, 324), /viewBox="0 0 324 250"/);
  assert.match(engineChart(session(600), config, 580), /viewBox="0 0 580 360"/, "taller where there is room");
  assert.match(engineChart(session(600), config, 0), /viewBox="0 0 640 360"/, "a box that is not on screen yet");
  assert.match(aheadChart(walk(600), HORIZONS, 324), /viewBox="0 0 324 210"/);
  assert.match(aheadChart(walk(600), HORIZONS, 0), /viewBox="0 0 640 300"/);
});

// A walk with the forecast beside the engine.
const HORIZONS = [60, 300, 600];
const NOTHING = { sound: 0, hurry: 0, stop: 0, vehicle: 0, route: 0, dark: 0 };
const ahead = (extra = {}) => ({
  available: ["sound", "movement", "location", "route"], inputs: { ...NOTHING }, scores: [0, 0, 0], halfWidth: [1, 0.8, 0.6],
  shares: { ...NOTHING }, threshold: 2.47, ask: false, dark: false, body: "walking", speed: 1.24, ...extra,
});
const walk = (lengthS, last = {}) => session(lengthS).map((d, i, all) => ({ ...d, contributions: [], ahead: ahead(i === all.length - 1 ? last : {}) }));
const text = (rows) => Object.fromEntries(rows.map((r) => [r.id, r.text]));

test("the five signals say what each one notices, and that a missing one is missing", () => {
  const rows = signalRows(ahead(), { route: true, routeM: 12.4 });
  assert.deepEqual(rows.map((r) => r.id), ["sound", "movement", "location", "route", "surroundings"]);
  assert.deepEqual(text(rows), {
    sound: "Ordinary sounds", movement: "Walking", location: "Walking pace, 1.2 m/s", route: "12 m from your usual route", surroundings: "Daylight",
  });
  assert.ok(rows.every((r) => r.on && r.share === 0));

  const loud = signalRows(ahead({ shares: { ...NOTHING, sound: 1.2, hurry: 2.47, dark: 0.1 }, dark: true, body: "running", speed: 3 }), { rain: true });
  assert.equal(text(loud).sound, "A sound that can mean distress");
  assert.equal(text(loud).movement, "Running");
  assert.equal(text(loud).surroundings, "Dark outside, rain");
  assert.equal(loud[1].share, 1, "enough to ask by itself");
  assert.ok(loud[0].share > 0.4 && loud[0].share < 0.6);

  const bare = signalRows(ahead({ available: ["sound"], body: null, speed: null }), { location: false });
  assert.deepEqual(bare.map((r) => r.on), [true, false, false, false, true]);
  assert.equal(text(bare).movement, "No motion sensor here");
  assert.equal(text(bare).location, "Location is off");
  assert.equal(text(bare).route, "No usual route chosen");
  assert.equal(text(signalRows(null)).sound, "The microphone is off");
});

test("a check-in names what caused it, the strongest sign first", () => {
  const asked = { ahead: ahead({ ask: true, shares: { ...NOTHING, sound: 0.8, hurry: 1.9, route: 0.1 } }), contributions: [] };
  assert.deepEqual(causes(asked), ["You are running", "A sound that can mean distress"]);
  const engine = { ahead: ahead({ shares: { ...NOTHING, hurry: 2 } }), contributions: [["base", -9], ["place", 0], ["sound", 4.1], ["route", 0.1], ["silence", 0]] };
  assert.deepEqual(causes(engine), ["A sound that can mean distress"], "the engine asked by itself");
});

test("the forecast is told in words anyone can read", () => {
  assert.equal(timesWords(0), "About as usual");
  assert.equal(timesWords(Math.log(3)), "3 times a quiet walk");
  assert.equal(timesWords(Math.log(3.24)), "3.2 times a quiet walk");
  assert.equal(timesWords(Math.log(41.7)), "42 times a quiet walk");
  const drawn = aheadChart(walk(900, { scores: [2, 1.8, 1.2] }), HORIZONS, 480);
  assert.match(drawn, /aria-label="The next ten minutes: 6 times a quiet walk within five minutes\. VIGILIA asks at 12 times\."/);
  assert.equal(aheadChart(session(60).map((d) => ({ ...d, ahead: null })), HORIZONS, 480), "", "no microphone, no forecast");
});

test("exactly one of the five steps is the current one", () => {
  for (let level = 0; level <= 4; level++) {
    const drawn = stepList(level);
    assert.equal(drawn.match(/<li/g).length, 5);
    assert.equal(drawn.match(/aria-current="step"/g).length, 1);
    assert.equal(drawn.split("<li").findIndex((part) => part.includes("aria-current")) - 1, level);
  }
});

test("everything the walk page can say has Kannada", () => {
  const words = new Set([...stepList(0).matchAll(/<(?:b|span)>([^<]+)</g)].map((m) => m[1]));
  const states = [null, ahead(), ahead({ body: "still", speed: 0.1 }), ahead({ inputs: { ...NOTHING, stop: 1 }, speed: 0.1 }), ahead({ speed: 9 }),
    ahead({ body: "running", dark: true, shares: { ...NOTHING, sound: 1, hurry: 1, route: 1 } }), ahead({ available: ["sound"] })];
  for (const state of states) {
    for (const options of [{}, { location: false }, { route: true, routeM: 12 }, { route: true }, { rain: true }, { micOff: true }]) {
      for (const row of signalRows(state, options)) words.add(row.name).add(row.text);
    }
  }
  for (const sign of ["sound", "hurry", "stop", "vehicle", "route"]) words.add(causes({ ahead: ahead({ ask: true, shares: { ...NOTHING, [sign]: 2 } }) })[0]);
  for (const score of [0, 1, 4]) words.add(timesWords(score)).add(aheadChart(walk(60, { scores: [score, score, score] }), HORIZONS, 480).match(/aria-label="([^"]+)"/)[1]);
  const missing = [...words].filter((w) => /[a-z]/i.test(w) && !/^L\d$/.test(w) && !(w in KN) && !KN_PATTERNS.some(([p]) => p.test(w)));
  assert.deepEqual(missing, []);
});

test("colours come from the page's theme, not from the drawing", () => {
  const drawn = engineChart(session(600), config, 640) + aheadChart(walk(600), HORIZONS, 640) + stepList(2);
  assert.doesNotMatch(drawn, /#[0-9a-f]{3,6}\b/i);
  assert.doesNotMatch(drawn, /style=/, "the page's security policy blocks inline styles");
});
