// Concern rules v2: the same answers as the Python twin, and what each new part may and may not say.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { ConcernMonitorV2, rulesV2FromJson } from "../src/forecast/concern-v2.js";

const read = (path) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), "utf8"));
const rules = rulesV2FromJson(read("docs/models/browser/concern_rules_v2.json"));
const cases = JSON.parse(gunzipSync(readFileSync(new URL("../../tests/reference_cases/concern_v2.json.gz", import.meta.url))).toString("utf8"));

function run({ rows, mode }) {
  const monitor = new ConcernMonitorV2({ rules, mode });
  return rows.map(([t, sound, body, speed, metres, rough, answer]) => {
    if (answer !== null) monitor.reset(answer || null);
    monitor.last = monitor.judge(t, { sound, body: body && { still: body[0], walking: body[1], running: body[2] }, speed, metres, rough });
    return monitor.last;
  });
}
const plain = (c) => ({
  state: c.state, because: c.because, signs: c.signs.map((s) => [s.kind, s.strength, s.forS]), causes: c.causes, ask_for_s: c.askForS,
  trend: [c.trend.is, c.trend.why], confidence: [c.confidence.level, c.confidence.why.map((w) => (w.sensor ? `missing:${w.sensor}` : w.what))],
  pattern: c.sequence.pattern, steps: c.sequence.steps.map((e) => [e.kind, e.atS]),
});

for (const one of cases) {
  test(`the browser and Python agree: ${one.name}`, () => {
    run(one).forEach((c, i) => assert.deepEqual(plain(c), one.expect[i], `at ${one.rows[i][0]} s`));
  });
}

const named = (name) => run(cases.find((c) => c.name === name));
const turns = (out) => out.map((c) => c.trend.is).filter((is, i, all) => is !== all[i - 1]);

test("an ordinary walk is steady, and never asked about", () => {
  const out = named("ordinary walk");
  assert.deepEqual(turns(out), ["unknown", "steady"]);
  assert.ok(out.every((c) => !c.ask));
  assert.equal(out.at(-1).confidence.level, "high");
  assert.deepEqual(out[0].confidence.why, [{ what: "little-time" }]);
});

test("one loud sound rises, eases and settles, and never leads to a question", () => {
  const out = named("one loud sound");
  assert.deepEqual(turns(out), ["unknown", "steady", "rising", "steady", "easing", "steady"]);
  assert.ok(out.every((c) => !c.ask));
});

test("a lost sensor gives unknown, never easing", () => {
  for (const name of ["the microphone is lost and comes back", "a sensor is lost while things ease"]) {
    for (const c of named(name)) if (c.trend.why === "lost-sensor") assert.equal(c.trend.is, "unknown");
    const lost = named(name).filter((c) => !(c.sensors.sound && c.sensors.movement && c.sensors.location));
    assert.ok(lost.length && lost.every((c) => c.trend.is !== "easing"), name);
    assert.equal(lost.at(-1).trend.is, "unknown");
  }
});

test("the trend does not flicker, even when the readings do", () => {
  for (const { rows, mode } of cases.filter((c) => c.name.startsWith("wild"))) {
    const out = run({ rows, mode });
    let since = null;
    out.forEach((c, i) => {
      const before = out[i - 1]?.trend.is;
      if (c.trend.is === before) return;
      if (since !== null && before !== "unknown" && c.trend.is !== "unknown") assert.ok(c.timeS - since >= rules.trend.persist_s, `at ${c.timeS} s`);
      since = c.timeS;
    });
  }
});

test("left the route, ran, then stopped: named in order, from two causes, and asked about", () => {
  const out = named("left the route, ran, stopped"), asked = out.find((c) => c.sequence.pattern?.length === 3);
  assert.deepEqual(asked.sequence.pattern, ["route", "running", "sudden"]);
  assert.ok(asked.ask && asked.causes === 2);
  assert.ok(out.some((c) => c.trend.is === "rising"));
});

test("running and then stopping is one cause: watched, not asked about", () => {
  const rows = [], body = { walk: [0.02, 0.96, 0.02], run: [0.01, 0.07, 0.92], still: [0.97, 0.02, 0.01] };
  for (let t = 0; t < 400; t += 5) rows.push([t, -3, t < 100 ? body.walk : t < 140 ? body.run : body.still, t < 100 ? 1.3 : t < 140 ? 3 : 0, null, false, null]);
  const out = run({ rows, mode: "walk" });
  assert.ok(out.some((c) => c.signs.some((s) => s.kind === "sudden")));
  assert.ok(out.every((c) => !c.ask && c.causes <= 1));
});

test("a cry between running and stopping is still remembered while the person stands there", () => {
  const out = named("ran, a cry, stopped"), first = out.find((c) => c.ask);
  assert.ok(first);
  const later = out.find((c) => c.timeS >= first.timeS + 120);
  assert.ok(later.ask && later.because === "sequence", "the evidence ran out before anyone could be asked twice");
});

test("a reason quiets only the signs it explains", () => {
  const monitor = () => {
    const m = new ConcernMonitorV2({ rules });
    const at = (t, more) => (m.last = m.judge(t, { sound: -3, body: { still: 0, walking: 0, running: 1 }, speed: 3, metres: 300, rough: false, ...more }));
    for (let t = 0; t <= 100; t += 5) at(t);
    return { m, at };
  };
  const bus = monitor();
  assert.ok(bus.m.last.ask);
  bus.m.reset("bus");
  assert.deepEqual(bus.at(105).signs, []);
  assert.equal(bus.at(110, { sound: 5 }).signs[0].kind, "sound", "a new sign still counts");
  const way = monitor();
  way.m.reset("other-way");
  assert.deepEqual(way.at(105).signs.map((s) => s.kind), ["running"], "running was not explained");
  const quiet = monitor();
  quiet.m.reset("other-way");
  let c;
  for (let t = 105; t <= 100 + rules.answers["other-way"].route + 5; t += 5) c = quiet.at(t);
  assert.ok(c.signs.some((s) => s.kind === "route"), "it is quiet for a limited time only");
  assert.throws(() => quiet.m.reset("nothing"));
});

test("darkness changes nothing", () => {
  const one = cases.find((c) => c.name === "left the route, ran, stopped");
  const light = run(one).map((c) => c.state);
  const dark = new ConcernMonitorV2({ rules, dark: () => true });
  const out = one.rows.map(([t, sound, body, speed, metres, rough]) => dark.judge(t, { sound, body: { still: body[0], walking: body[1], running: body[2] }, speed, metres, rough }).state);
  assert.deepEqual(out, light);
});

test("the signs are begun by the same numbers as in version 1", () => {
  const v1 = read("docs/models/browser/concern_rules_v1.json");
  for (const kind of ["running", "stop", "vehicle", "route"]) assert.deepEqual(rules[kind], v1[kind]);
  assert.equal(rules.sound.llr, v1.sound.llr);
});
