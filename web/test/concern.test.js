import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ConcernMonitor, rulesFromJson } from "../src/forecast/concern.js";
import { ANSWER_WAIT_S, COUNTDOWN_S, Intervention } from "../src/session/intervention.js";

const rules = rulesFromJson(JSON.parse(readFileSync(new URL("../../docs/models/browser/concern_rules_v1.json", import.meta.url), "utf8")));

/** Drive a monitor with a script: at(timeS) gives the readings of that moment. */
function drive(at, { seconds = 600, monitor = {}, from = 0, on = null } = {}) {
  let now = {};
  const has = (k) => (k in now ? now[k] : null);
  const m = on ?? new ConcernMonitor({
    rules,
    motion: { update: () => (has("running") === null ? { available: false } : { available: true, running: now.running, walking: 1 - now.running, still: 0 }) },
    pace: { update: () => (has("speed") === null ? { available: false } : { available: true, speed: now.speed }) },
    routeM: () => has("metres"),
    ...monitor,
  });
  const out = [];
  for (let s = from; s <= seconds; s += 5) {
    now = at(s);
    out.push(m.update(s, { sound: has("sound") === null ? { available: false, llr: 0 } : { available: true, llr: now.sound } }));
  }
  return { m, out, last: out.at(-1) };
}
const quiet = { sound: -3, running: 0, speed: 1.3, metres: 10 };

test("an ordinary walk stays routine and is never asked about", () => {
  const { out } = drive(() => quiet, { seconds: 3600 });
  assert.ok(out.every((c) => c.state === "routine" && !c.ask));
  assert.equal(out[0].reliability, "good");
});

test("no sensor means not enough information, never safety", () => {
  const { last } = drive(() => ({}));
  assert.deepEqual([last.state, last.ask, last.reliability], ["insufficient", false, "none"]);
  assert.equal(drive(() => ({ sound: -3 })).last.reliability, "limited");
});

test("a single loud sound is watched, and asked about only if it comes back", () => {
  const once = drive((s) => ({ ...quiet, sound: s === 30 ? 5 : -3 }), { seconds: 120 }).out;
  assert.equal(once[6].state, "monitor");
  assert.ok(once.every((c) => !c.ask));
  assert.equal(once.at(-1).state, "routine");
  const twice = drive((s) => ({ ...quiet, sound: s === 30 || s === 50 ? 5 : -3 }), { seconds: 60 });
  assert.ok(twice.last.ask);
  assert.equal(twice.last.because, "strong");
});

test("leaving the route alone does not ask; with a long stop it does", () => {
  const off = drive((s) => ({ ...quiet, metres: s > 60 ? 300 : 10 }), { seconds: 400 });
  assert.equal(off.last.state, "monitor");
  assert.ok(off.out.every((c) => !c.ask));
  const both = drive((s) => ({ ...quiet, metres: s > 60 ? 300 : 10, speed: s > 120 ? 0 : 1.3 }), { seconds: 400 });
  assert.equal(both.last.because, "together");
});

test("running and riding are one kind of evidence, and riding is normal on a ride", () => {
  assert.equal(drive(() => ({ ...quiet, running: 1, speed: 6 })).last.ask, false);
  assert.deepEqual(drive(() => ({ ...quiet, speed: 9 }), { monitor: { mode: "ride" } }).last.signs, []);
});

test("somebody who has not set off yet is not 'stopped'", () => {
  assert.deepEqual(drive(() => ({ ...quiet, speed: 0 }), { seconds: 1200 }).last.signs, []);
});

test("darkness never raises the concern", () => {
  assert.equal(drive(() => quiet, { monitor: { dark: () => true } }).last.state, "routine");
});

test("'I'm okay' explains the signs that were there, for ten minutes, and no others", () => {
  const at = (s) => ({ ...quiet, metres: 300, speed: s > 60 ? 0 : 1.3 });
  const { m, last } = drive(at, { seconds: 300 });
  assert.ok(last.ask);
  m.reset();
  assert.deepEqual(m.update(305, { sound: { available: true, llr: -3 } }).signs, []);
  m.update(310, { sound: { available: true, llr: 5 } });
  assert.equal(m.update(315, { sound: { available: true, llr: 5 } }).ask, true);
});

const asking = { ask: true, signs: [{}] };
const calm = { ask: false, signs: [] };

test("silence alone recommends nothing; silence with lasting signs does", () => {
  const i = new Intervention();
  i.asked(10);
  assert.equal(i.update(10 + ANSWER_WAIT_S, calm).name, "check");
  const j = new Intervention();
  j.asked(10);
  assert.equal(j.update(40, asking).name, "check");
  const r = j.update(10 + ANSWER_WAIT_S, asking);
  assert.deepEqual([r.name, r.countdownS, r.send], ["recommended", null, false]);
  assert.equal(j.update(5000, asking).send, false); // nobody allowed a countdown
});

test("a countdown runs only when it was allowed, can be cancelled, and sends once", () => {
  const start = () => { const i = new Intervention({ countdown: true }); i.asked(0); return i; };
  const i = start();
  assert.equal(i.update(60, asking).countdownS, COUNTDOWN_S);
  assert.equal(i.update(75, asking).countdownS, 15);
  const sent = i.update(90, asking);
  assert.deepEqual([sent.name, sent.send], ["requested", true]);
  assert.equal(i.update(95, asking).send, false);
  const c = start();
  c.update(60, asking);
  c.cancelCountdown();
  assert.deepEqual([c.update(200, asking).send, c.state], [false, 3]);
  const g = start();
  g.update(60, asking);
  assert.equal(g.update(65, calm).name, "check"); // the signs went away
  assert.equal(g.update(200, calm).send, false);
  const o = start();
  o.update(60, asking);
  o.okay(70);
  assert.deepEqual([o.update(200, calm).name, o.update(205, calm).send], ["routine", false]);
});

test("the person's own request goes straight to requested, whatever the signs", () => {
  const i = new Intervention();
  i.help(3);
  assert.equal(i.update(5, calm).name, "requested");
  i.okay(9);
  assert.equal(i.update(10, calm).name, "routine");
});
