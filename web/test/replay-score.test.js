// The real-journey replay scorer, on MADE-UP records (never results): only agreed blind labels count, only live
// consented records are used, and nothing is compared before there are enough journeys.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ENOUGH, asJourney, replayScore } from "../scripts/replay-score.mjs";
import { annotation } from "../src/research/study.js";

function record(session, { stopAt = null } = {}) {
  const rows = [];
  for (let t = 0; t <= 900; t += 5) {
    const stopped = stopAt !== null && t >= stopAt;
    rows.push({ t, movement: stopped ? "still" : "walking", speed: stopped ? 0 : 1.3, routeM: 8, sound: -3, quality: "good" });
  }
  return { schema: "vigilia-journey-2", session, participant: "p-1", consent: { version: 1 }, source: "live sensors of the volunteer's own device", everyS: 5, rows, decisions: { checkIns: [], levels: [], alertsSent: 0 } };
}

test("a kept journey replays as sensor rows in time", () => {
  const j = asJourney(record("s", { stopAt: 300 }));
  assert.equal(j.seconds, 900);
  assert.equal(j.at(100).speed, 1.3);
  assert.equal(j.at(302).speed, 0, "the latest row at or before the time");
  assert.equal(asJourney({ rows: [{ t: 0, movement: null, speed: null, routeM: null, sound: null }] }).at(0).body, null, "a gap stays a gap");
});

test("only agreed labels count, and too few journeys are not compared", () => {
  const journeys = [record("s-1"), record("s-2"), { ...record("s-3"), source: "simulated" }];
  const notes = [
    annotation({ session: "s-1", annotator: "a-01", label: "none" }), annotation({ session: "s-1", annotator: "a-02", label: "none" }),
    annotation({ session: "s-2", annotator: "a-01", label: "none" }), annotation({ session: "s-2", annotator: "a-02", label: "check" }),
    annotation({ session: "s-3", annotator: "a-01", label: "none" }), annotation({ session: "s-3", annotator: "a-02", label: "none" }),
  ];
  const out = replayScore(journeys, notes.map((decision) => ({ decision })));
  assert.equal(out.journeysKept, 2, "the simulated record is not used");
  assert.equal(out.agreedJourneys, 1);
  assert.equal(out.disagreements, 1);
  assert.equal(out.enoughToCompare, false);
  assert.equal(out.systems, null);
});

test("with enough agreed journeys every system is scored, live first", () => {
  const journeys = [], notes = [];
  for (let i = 0; i < ENOUGH; i++) {
    journeys.push(record(`s-${i}`, { stopAt: i % 2 ? 300 : null }));
    for (const a of ["a-01", "a-02"]) notes.push(annotation({ session: `s-${i}`, annotator: a, label: "none" }));
  }
  const out = replayScore(journeys, notes);
  assert.equal(out.enoughToCompare, true);
  assert.deepEqual(Object.keys(out.systems).slice(0, 2), ["live", "threshold"]);
  assert.equal(out.systems.live.journeys, ENOUGH);
});
