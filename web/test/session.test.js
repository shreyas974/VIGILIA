// The browser session (software plan W2-W5): the route expert against the frozen Python model,
// the place lookup, the resampler, and the session controller driven by a simulated clock.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { rulesV2FromJson } from "../src/forecast/concern-v2.js";
import { configFromJson, Level } from "../src/types.js";
import { SessionController } from "../src/session/controller.js";
import { RouteTracker, corridorStore, distanceToLine, features, routeLlr, simplify } from "../src/session/route.js";
import { microphoneErrorMessage } from "../src/session/sensors.js";
import { KN } from "../src/i18n-kn.js";
import { Resampler } from "../src/sound/resample.js";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const dataRoot = process.env.VIGILIA_DATA_DIR ?? join(repo, "data");
const routeFile = join(dataRoot, "processed", "web_models", "route_web.json");
const routeModel = existsSync(routeFile) ? JSON.parse(readFileSync(routeFile, "utf8")) : null;
const routeReference = JSON.parse(readFileSync(join(repo, "tests", "reference_cases", "route_web.json"), "utf8"));
const engineCard = JSON.parse(readFileSync(join(repo, "docs", "models", "engine_v1.json"), "utf8"));
const config = configFromJson(engineCard.config);

test("route expert reproduces the frozen model's margins and LLRs", {
  skip: routeModel ? false : "run `python -m vigilia.route.web_export` to write the route model",
}, () => {
  assert.equal(routeModel.model_sha256, routeReference.model_sha256);
  let worst = 0;
  routeReference.rows.forEach((row, i) => {
    worst = Math.max(worst, Math.abs(routeLlr(routeModel, row) - routeReference.llr[i]));
  });
  assert.ok(worst < 1e-9, `largest LLR difference ${worst}`);
});

test("distance to a corridor line, in metres", () => {
  // Two points about 111 m apart north-south along a meridian.
  const line = [[12.9716, 77.5946], [12.9726, 77.5946]];
  assert.ok(distanceToLine(12.9721, 77.5946, line) < 0.01);
  const east = distanceToLine(12.9721, 77.5956, line); // 0.001 degrees east
  assert.ok(Math.abs(east - 108.4) < 1, `east ${east}`);
  assert.ok(Math.abs(distanceToLine(12.9736, 77.5946, line) - 111.2) < 1); // past the end
  assert.equal(simplify([[0, 0], [0, 0.00001], [0, 0.001]]).length, 2);
});

test("route features follow the research pipeline's windows", () => {
  const model = { stale_s: 60, d_metres: 100 };
  const times = [0, 30, 60, 90, 120, 150];
  const distances = [10, 12, 20, 30, 40, 55];
  const row = features(times, distances, 150, model);
  // last 60 s: fixes at 90, 120, 150; last 120 s starts at the fix at 30
  assert.deepEqual(row, [55, (30 + 40 + 55) / 3, 55, 55 - 30, 55 - 12]);
  assert.equal(features(times, distances, 215, model), null); // last fix 65 s old
  assert.equal(features(times, [...distances.slice(0, 5), 150], 150, model), null); // outside d
});

test("route tracker: warm-up, forecasts every 30 s, no corridor means unavailable", {
  skip: routeModel ? false : "route model not exported",
}, () => {
  const corridor = { id: "c", name: "test", points: [[12.97, 77.59], [12.98, 77.59]] };
  const tracker = new RouteTracker(routeModel, corridor);
  for (let t = 0; t <= 120; t += 5) tracker.addFix(t, 12.97 + t * 0.00005, 77.59);
  assert.deepEqual(tracker.update(55), { available: true, llr: 0 }); // warm-up
  const at60 = tracker.update(60);
  assert.equal(at60.available, true);
  assert.notEqual(at60.llr, 0);
  assert.deepEqual(tracker.update(65), { available: true, llr: 0 }); // between forecasts
  assert.equal(tracker.update(200).available, false); // fix too old
  const none = new RouteTracker(routeModel, null);
  none.addFix(0, 12.97, 77.59);
  assert.deepEqual(none.update(1), { available: false, llr: 0 });
});

test("corridors are stored locally and can be forgotten", () => {
  const memory = new Map();
  const storage = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) };
  assert.deepEqual(corridorStore.list(storage), []);
  const saved = corridorStore.save("Home", [[12.97, 77.59], [12.971, 77.59], [12.972, 77.59]], storage);
  assert.equal(corridorStore.list(storage).length, 1);
  assert.throws(() => corridorStore.save("Short", [[1, 1]], storage));
  corridorStore.remove(saved.id, storage);
  assert.deepEqual(corridorStore.list(storage), []);
  storage.setItem("vigilia-corridors", "not json");
  assert.deepEqual(corridorStore.list(storage), []);
});

test("resampler keeps a 1 kHz tone and removes a 10 kHz tone (48 kHz to 16 kHz)", () => {
  const rate = 48000;
  const tone = (f) => Float32Array.from({ length: rate }, (_, i) => Math.sin((2 * Math.PI * f * i) / rate));
  const rms = (x) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
  for (const [f, low, high] of [[1000, 0.69, 0.72], [10000, 0, 0.01]]) {
    const r = new Resampler(rate, 16000);
    const input = tone(f);
    const out = [];
    for (let i = 0; i < input.length; i += 4096) out.push(...r.push(input.subarray(i, i + 4096)));
    assert.ok(Math.abs(out.length - 16000) < 40, `length ${out.length}`);
    const level = rms(out.slice(200, -200));
    assert.ok(level >= low && level <= high, `${f} Hz: rms ${level}`);
  }
});

/** An expert whose readings follow a script of { fromS, available, llr }. */
function scripted(script) {
  return {
    update(timeS) {
      const entry = [...script].reverse().find((s) => timeS >= s.fromS) ?? { available: false, llr: 0 };
      return { available: entry.available, llr: entry.llr };
    },
  };
}

test("session: with one sensor missing, quiet sound keeps L0", () => {
  // With two of the three experts missing, the interval alone reaches the L1 threshold, so the
  // engine asks a check (missing sensors never narrow the interval, P6); with one missing it does not.
  const quiet = scripted([{ fromS: 0, available: true, llr: -2 }]);
  const one = new SessionController({ config, experts: { sound: quiet } });
  assert.equal(one.update(5).level, Level.L1);
  const two = new SessionController({ config, experts: { sound: quiet, movement: scripted([{ fromS: 0, available: true, llr: 0 }]) } });
  for (let t = 5; t <= 60; t += 5) assert.equal(two.update(t).level, Level.L0);
});

test("session: strong sound asks a check, a help reply alerts contacts, confirmation allows 112", () => {
  const contacts = [{ id: "c1", accepted: true }, { id: "c2", accepted: false }];
  const s = new SessionController({
    config,
    experts: {
      sound: scripted([{ fromS: 0, available: true, llr: -2 }, { fromS: 60, available: true, llr: 6 }]),
      movement: scripted([{ fromS: 0, available: true, llr: 0 }]),
    },
    contacts: () => contacts,
  });
  for (let t = 5; t <= 55; t += 5) assert.equal(s.update(t).level, Level.L0);
  let checked = null;
  for (let t = 60; t <= 120 && !checked; t += 5) {
    const d = s.update(t);
    if (d.actions.some((a) => a.kind === "send_check")) checked = d;
  }
  assert.ok(checked, "a discreet check was sent");
  const help = s.reply(checked.timeS + 2, "help");
  assert.equal(help.level, Level.L3);
  const alert = help.actions.find((a) => a.kind === "alert_contacts");
  assert.deepEqual(alert?.recipients, ["c1"]); // only the accepted contact (P9)
  assert.ok(help.actions.some((a) => a.kind === "request_location_approval"));
  assert.ok(!help.actions.some((a) => a.kind === "open_emergency_dialler")); // no L4 without confirmation (P1)
  const confirmed = s.confirm(checked.timeS + 10);
  assert.equal(confirmed.level, Level.L4);
  assert.ok(confirmed.actions.some((a) => a.kind === "open_emergency_dialler"));
  const end = s.end(checked.timeS + 20);
  assert.equal(end.update.sessionEnd, "user");
  assert.throws(() => s.update(checked.timeS + 25));
});

test("session: SOS alerts accepted contacts in the same update, without sensors", () => {
  const s = new SessionController({ config, experts: {}, contacts: () => [{ id: "c1", accepted: true }] });
  s.update(5);
  const sos = s.sos(7);
  assert.equal(sos.update.manualSos, true);
  assert.deepEqual(sos.actions.find((a) => a.kind === "alert_contacts")?.recipients, ["c1"]);
  assert.notEqual(sos.level, Level.L4); // P1: SOS alone is not a confirmation
  assert.equal(s.update(12).update.manualSos, false); // the flag is used once
});

test("session: a lost sensor is reported once and paused updates count as monitoring lost", () => {
  const s = new SessionController({
    config,
    experts: { sound: scripted([{ fromS: 0, available: true, llr: -1 }, { fromS: 30, available: false, llr: 0 }]) },
  });
  const notices = [];
  for (let t = 5; t <= 90; t += 5) {
    for (const a of s.update(t).actions) if (a.kind === "notify_monitoring_loss") notices.push([t, a.detail]);
  }
  // Movement and route were never on, so they are reported too; the page words those as "off".
  assert.deepEqual(notices.filter((n) => n[1] === "sound").length, 1);
  const sound = notices.find((n) => n[1] === "sound");
  assert.ok(sound[0] > 55 && sound[0] <= 65, `notice at ${sound[0]}`);
  assert.ok(Math.abs(s.monitoringShare() - 25 / 90) < 1e-9); // available up to 25 s of 90 s

  const paused = new SessionController({ config, experts: { sound: scripted([{ fromS: 0, available: true, llr: -1 }]) } });
  paused.update(5);
  paused.update(10);
  paused.update(70); // the browser paused the page for a minute
  paused.update(75);
  assert.ok(Math.abs(paused.monitoringShare() - 15 / 75) < 1e-9);
});

test("session: decision records hold only the server's allowlisted fields", () => {
  const s = new SessionController({ config, experts: { sound: scripted([{ fromS: 0, available: true, llr: -1 }]) } });
  s.update(5);
  s.end(9.12345);
  for (const r of s.records()) assert.deepEqual(Object.keys(r).sort(), ["level", "p", "reason", "time_s"]);
  assert.equal(s.records()[1].time_s, 9.123);
  assert.throws(() => new SessionController({ config, experts: { hearing: scripted([]) } }));
});

test("microphone error messages cover permission denied, missing mic, busy and unsupported, with Kannada translations", () => {
  const cases = [
    [{ name: "NotAllowedError", message: "Permission denied" }, /blocked/i],
    [{ name: "NotFoundError", message: "Requested device not found" }, /No microphone/i],
    [{ name: "NotReadableError", message: "Could not start audio source" }, /busy/i],
    [{ name: "NotSupportedError", message: "No mediaDevices" }, /cannot access/i],
    [{ name: "OverconstrainedError", message: "Constraint" }, /does not support/i],
    [new Error("unexpected"), /could not start/i],
  ];
  for (const [err, pattern] of cases) {
    const msg = microphoneErrorMessage(err);
    assert.match(msg, pattern);
    assert.ok(msg in KN, `missing Kannada translation: ${msg}`);
  }
});

test("session: the early forecast can ask, starts afresh after an answer, and never goes further", () => {
  const seen = [];
  let resets = 0;
  const forecast = {
    update: (timeS, experts) => { seen.push([timeS, experts.sound.llr]); return { ask: timeS >= 20 && timeS < 40 }; },
    reset: () => { resets += 1; },
  };
  const s = new SessionController({
    config: { ...config, experts: ["sound"] }, forecast,
    experts: { sound: scripted([{ fromS: 0, available: true, llr: -1 }]) },
    contacts: () => [{ id: "c1", accepted: true }],
  });
  for (let t = 5; t < 20; t += 5) assert.equal(s.update(t).level, 0);
  const asked = s.update(20);
  assert.equal(asked.level, 1);
  assert.deepEqual(asked.actions.map((a) => a.kind), ["send_check"]);
  assert.equal(asked.ahead.ask, true, "the page can show why");
  for (let t = 25; t < 60; t += 5) assert.ok(s.update(t).level <= 1, "silence stays at L1");
  assert.equal(resets, 0);
  s.reply(60, "ok");
  assert.equal(resets, 1);
  assert.deepEqual(seen[0], [5, -1], "the forecast hears what the engine hears");
  assert.ok(!s.decisions.some((d) => d.actions.some((a) => a.kind === "alert_contacts")));
});

test("a live session tells the engine only about the experts it has, so a quiet walk is not asked about", async () => {
  // The defect of 26 Dec 2026: with the microphone alone, the two experts a walk never had widened the
  // engine's interval past the asking limit, and VIGILIA asked six times an hour with nothing wrong.
  const { LiveSession } = await import("../src/session/live.js");
  const rules = rulesV2FromJson(JSON.parse(readFileSync(new URL("../../docs/models/browser/concern_rules_v2.json", import.meta.url), "utf8")));
  const { SoundSensor, LocationSensor } = await import("../src/session/sensors.js");
  const kept = [SoundSensor.prototype.start, SoundSensor.prototype.update, LocationSensor.prototype.start];
  SoundSensor.prototype.start = async () => {};
  SoundSensor.prototype.update = () => ({ available: true, llr: -1 });
  LocationSensor.prototype.start = async () => { throw new Error("off"); };
  try {
    const live = new LiveSession({ config, rules });
    await live.start();
    assert.deepEqual(live.controller.config.experts, ["sound"]);
    assert.ok(config.experts.length > 1, "the tested settings know more experts");
    for (let t = 5; t <= 3600; t += 5) {
      const decision = live.controller.update(t);
      assert.equal(decision.level, 0, `at ${t} s`);
    }
  } finally {
    [SoundSensor.prototype.start, SoundSensor.prototype.update, LocationSensor.prototype.start] = kept;
  }
});

test("a phone lying still adds no metres walked; a walk does", async () => {
  // Phone test of 31 Dec 2026: the first GPS readings of a phone on a table added 40 m "walked".
  const { LiveSession } = await import("../src/session/live.js");
  const rules = rulesV2FromJson(JSON.parse(readFileSync(new URL("../../docs/models/browser/concern_rules_v2.json", import.meta.url), "utf8")));
  const { SoundSensor, LocationSensor } = await import("../src/session/sensors.js");
  const kept = [SoundSensor.prototype.start, LocationSensor.prototype.start];
  const north = (m) => 12.97 + m / 111195;
  const wobble = [0, 9, -7, 11, -4, 8, -10, 6, -3, 10, -8, 5, -6, 9, -9, 7, -5, 11, -2, 8];
  let fixes = [];
  SoundSensor.prototype.start = async () => { throw new Error("off"); };
  LocationSensor.prototype.start = async function () {
    for (const fix of fixes) this.onFix(fix);
  };
  try {
    fixes = wobble.map((m, i) => ({ timeS: i * 2, lat: north(m), lon: 77.59, accuracy: [35, 20, 12][Math.min(i, 2)] }));
    const still = new LiveSession({ config, rules, listen: false });
    await still.start();
    assert.equal(still.walkedM(), 0, "a still phone walked nowhere");
    fixes = wobble.map((m, i) => ({ timeS: i * 2, lat: north(2.6 * i + m / 3), lon: 77.59, accuracy: 8 }));
    const walk = new LiveSession({ config, rules, listen: false });
    await walk.start();
    assert.ok(walk.walkedM() > 40 && walk.walkedM() < 55, `about 49 m walked, got ${walk.walkedM()}`);
    walk.stop?.();
    still.stop?.();
  } finally {
    [SoundSensor.prototype.start, LocationSensor.prototype.start] = kept;
  }
});
