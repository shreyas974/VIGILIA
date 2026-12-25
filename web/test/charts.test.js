// The session charts (web/src/ui/charts.js): words that can be read on a phone, and an axis that
// still makes sense at the end of the longest session.

import { test } from "node:test";
import assert from "node:assert/strict";

import { bandChart, evidenceChart, minuteMarks } from "../src/ui/charts.js";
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
  assert.match(evidenceChart(session(600), "sound", config, 324), /viewBox="0 0 324 250"/);
  assert.match(bandChart(session(600), 300, 324, "05:00"), /viewBox="0 0 324 200"/);
  assert.match(evidenceChart(session(600), "sound", config, 580), /viewBox="0 0 580 360"/, "taller where there is room");
  assert.match(evidenceChart(session(600), "sound", config, 0), /viewBox="0 0 640 360"/, "a box that is not on screen yet");
});

test("the band chart names its moment, inside the picture on either side", () => {
  const early = bandChart(session(600), 60, 324, "01:00");
  const late = bandChart(session(600), 600, 324, "10:00");
  assert.match(early, /class="when"[^>]*text-anchor="start">01:00</);
  assert.match(late, /class="when"[^>]*text-anchor="end">10:00</);
  assert.equal(bandChart([decision(5)], 5, 324), "", "one decision is no band");
});

test("colours come from the page's theme, not from the drawing", () => {
  const drawn = evidenceChart(session(600), "sound", config, 640) + bandChart(session(600), 300, 640, "05:00");
  assert.doesNotMatch(drawn, /#[0-9a-f]{3,6}\b/i);
  assert.doesNotMatch(drawn, /style=/);
});
