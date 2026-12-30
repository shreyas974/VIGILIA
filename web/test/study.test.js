// The real-world study helpers: the plan comes first, the annotator is blind to VIGILIA's decisions, and the
// scores come from the annotation. The journeys here are test fixtures written for this file, not data.
import assert from "node:assert/strict";
import { test } from "node:test";

import { agree, agreeOnsets, annotation, blind, decisions, onsetAnnotation, outcome, plan, readBlinded, score, studyRecord } from "../src/research/study.js";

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

test("onsets: a code, never a name; kinds from the plan; inside the journey", () => {
  const made = onsetAnnotation({ session: "s-1", annotator: "a-01", onsets: [{ t: 300.4, kind: "run" }, { t: 120, kind: "stop" }], durationS: 900 });
  assert.deepEqual(made.onsets, [{ t: 120, kind: "stop" }, { t: 300, kind: "run" }]);
  assert.equal(made.none, false);
  assert.equal(onsetAnnotation({ session: "s-1", annotator: "a-02" }).none, true, "no sign is an answer too");
  assert.throws(() => onsetAnnotation({ session: "s-1", annotator: "Annotator A", onsets: [] }));
  assert.throws(() => onsetAnnotation({ session: "s-1", annotator: "a-01", onsets: [{ t: 10, kind: "danger" }] }));
  assert.throws(() => onsetAnnotation({ session: "s-1", annotator: "a-01", onsets: [{ t: 1000, kind: "run" }], durationS: 900 }));
});

test("onsets agree only when the same kind lies close; the rest is left out", () => {
  const a = onsetAnnotation({ session: "s", annotator: "a-01", onsets: [{ t: 100, kind: "run" }, { t: 400, kind: "stop" }] });
  const b = onsetAnnotation({ session: "s", annotator: "a-02", onsets: [{ t: 110, kind: "run" }, { t: 405, kind: "detour" }] });
  const both = agreeOnsets(a, b);
  assert.deepEqual(both.agreed, [{ t: 105, kind: "run", apartS: 10 }]);
  assert.equal(both.unmatched, 2);
  assert.throws(() => agreeOnsets(a, { ...b, session: "other" }));
});

test("the blinded copy keeps sensor gaps and the clock, and still no decision", () => {
  const rows = [{ t: 5, movement: null, speed: null, routeM: null, sound: null, quality: "none", gpsM: 40, dark: true, missing: ["motion", "location", "route", "sound"] }];
  const seen = blind({ schema: "vigilia-journey-2", session: "s", everyS: 5, startedAt: "2026-12-30T10:00:00.000Z", rows, checkIns: [{ t: 5 }], decisions: { levels: [] }, reported: {} });
  assert.deepEqual(seen.rows, rows);
  assert.equal(seen.startedAt, "2026-12-30T10:00:00.000Z");
  assert.doesNotMatch(JSON.stringify(seen), /checkIns|decisions|level|signs/);
});

test("the annotation page opens only blinded files", () => {
  assert.match(readBlinded("not json").error, /not a journey file/);
  assert.match(readBlinded(JSON.stringify({ schema: "vigilia-journey-2", session: "s", rows: [{ t: 0 }] })).error, /not blinded/);
  assert.match(readBlinded(JSON.stringify({ schema: "vigilia-journey-2-blind", session: "s", rows: [{ t: 0, level: 3 }] })).error, /decisions of VIGILIA/);
  assert.match(readBlinded(JSON.stringify({ schema: "vigilia-journey-2-blind", session: "s", rows: [] })).error, /no rows/);
  assert.equal(readBlinded(JSON.stringify({ schema: "vigilia-journey-2-blind", session: "s", rows: [{ t: 0, speed: 1 }] })).journey.session, "s");
});

test("a rehearsal counts only when written before the journey started, and only once", async () => {
  const { nextPlan } = await import("../src/session/collect.js");
  const box = new Map(), storage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v), removeItem: (k) => box.delete(k) };
  nextPlan.write({ rehearsal: "stop", atMinute: 6 }, storage, new Date("2026-12-30T10:00:00Z"));
  assert.equal(nextPlan.read(storage).rehearsal, "stop");
  const used = nextPlan.take("2026-12-30T10:05:00Z", storage);
  assert.deepEqual([used.kind, used.rehearsal, used.atMinute], ["rehearsal", "stop", 6]);
  assert.equal(nextPlan.take("2026-12-30T11:00:00Z", storage).kind, "ordinary", "used once");
  nextPlan.write({ rehearsal: "run", atMinute: 3 }, storage, new Date("2026-12-30T12:10:00Z"));
  assert.equal(nextPlan.take("2026-12-30T12:00:00Z", storage).kind, "ordinary", "written after the start: not a rehearsal");
  assert.throws(() => nextPlan.write({ rehearsal: "danger", atMinute: 3 }, storage));
});
