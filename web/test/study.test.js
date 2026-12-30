// The real-world study helpers: the plan comes first, the annotator is blind to VIGILIA's decisions, and the
// scores come from the annotation. The journeys here are test fixtures written for this file, not data.
import assert from "node:assert/strict";
import { test } from "node:test";

import { agree, annotation, blind, decisions, outcome, plan, score, studyRecord } from "../src/research/study.js";

const trace = [
  { t: 0, state: "routine", signs: [], sound: -2, body: "walking", speed: 1.3, metres: 4, reliability: "good", confidence: "high", level: 0 },
  { t: 5, state: "check", signs: ["running"], sound: -2, body: "running", speed: 3, metres: 5, reliability: "good", confidence: "medium", level: 2 },
  { t: 10, state: "routine", signs: [], sound: -2, body: "walking", speed: 1.2, metres: 5, reliability: "good", confidence: "high", level: 0 },
];
const events = [{ time_s: 0, kind: "start" }, { time_s: 5, kind: "check" }, { time_s: 17, kind: "reply_ok" }, { time_s: 30, kind: "end" }];

test("a rehearsal must be planned before the journey, from the safe list", () => {
  assert.throws(() => plan({ kind: "rehearsal" }));
  assert.throws(() => plan({ kind: "something" }));
  const p = plan({ kind: "rehearsal", rehearsal: "run", atMinute: 4.4 });
  assert.equal(p.atMinute, 4);
  assert.ok(Object.isFrozen(p));
  assert.throws(() => studyRecord({ rows: [] }, { events, trace }));
});

test("the decision record has delivery, answer and response time of each check-in", () => {
  const d = decisions(events, trace, [1, 2, 3, 4]);
  assert.deepEqual(d.checkIns, [{ sentS: 5, deliveredS: 5, answer: "ok", answeredS: 17, responseS: 12 }]);
  assert.equal(d.unanswered, 0);
  assert.deepEqual(d.levels.map((l) => l.level), [0, 2, 0]);
  assert.equal(d.updateMs.n, 4);
  assert.equal(outcome(d), "check");
});

test("the annotator's copy has no decisions in it", () => {
  const rec = studyRecord({ schema: "vigilia-journey-1", session: "s1", everyS: 5, rows: trace.map((r) => ({ t: r.t, movement: r.body, speed: r.speed, routeM: r.metres, sound: r.sound, quality: r.reliability })), checkIns: [{ t: 5, signs: ["running"] }], reported: { travel: "walk", checkInUseful: "no" } }, { studyPlan: plan(), events, trace });
  const seen = JSON.stringify(blind(rec));
  for (const word of ["level", "check", "signs", "state", "decisions", "checkInUseful", "reply"]) assert.ok(!seen.includes(word), word);
});

test("annotators are codes, labels are fixed, and only agreed labels are scored", () => {
  assert.throws(() => annotation({ session: "s1", annotator: "Priya", label: "none" }));
  assert.throws(() => annotation({ session: "s1", annotator: "a-01", label: "danger" }));
  const list = [
    annotation({ session: "s1", annotator: "a-01", label: "check" }), annotation({ session: "s1", annotator: "a-02", label: "check" }),
    annotation({ session: "s2", annotator: "a-01", label: "none" }), annotation({ session: "s2", annotator: "a-02", label: "check" }),
  ];
  const { agreed, pairs } = agree(list);
  assert.equal(pairs, 2);
  assert.deepEqual([...agreed], [["s1", "check"]]);
  const s = score([{ want: "check", got: "check" }, { want: "offer", got: "check" }, { want: "none", got: "offer" }]);
  assert.equal(s.missedAssistance, 1);
  assert.equal(s.unnecessaryEscalation, 0.5);
});
