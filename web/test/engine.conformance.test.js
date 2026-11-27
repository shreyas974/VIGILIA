// Python-JavaScript conformance (protocol v1.3, section 11): replays the reference sessions written
// by `python -m vigilia.engine.reference` and requires every log-odds, probability and contribution
// to match within the stored tolerance (1e-6), and every level, reason and action to match exactly.

import assert from "node:assert/strict";
import { test } from "node:test";

import { step } from "../src/engine.js";
import { Level, configFromJson, initialState } from "../src/types.js";
import { engineCases, updateFromJson } from "./reference.js";

const cases = engineCases();

test("every decision matches the Python reference", (t) => {
  const tolerance = cases.tolerance;
  let decisions = 0;
  let worst = 0;
  const close = (where, name, want, got) => {
    const diff = Math.abs(want - got);
    worst = Math.max(worst, diff);
    assert.ok(diff <= tolerance, `${where}: ${name} differs by ${diff}`);
  };
  cases.sessions.forEach((session, s) => {
    const config = configFromJson(session.config);
    let state = initialState();
    session.updates.forEach((u, i) => {
      let got;
      [state, got] = step(state, updateFromJson(u), config);
      const want = session.decisions[i];
      const where = `session ${s}, update ${i}`;
      assert.equal(got.level, want.level, `${where}: level`);
      assert.equal(got.reason, want.reason, `${where}: reason`);
      close(where, "log_odds", want.log_odds, got.logOdds);
      close(where, "p", want.p, got.p);
      close(where, "p_low", want.p_low, got.pLow);
      close(where, "p_high", want.p_high, got.pHigh);
      close(where, "silence_llr", want.silence_llr, got.silenceLlr);
      assert.equal(got.contributions.length, want.contributions.length, `${where}: contributions`);
      want.contributions.forEach(([name, value], j) => {
        assert.equal(got.contributions[j][0], name, `${where}: contribution name`);
        close(where, `contribution ${name}`, value, got.contributions[j][1]);
      });
      assert.deepEqual(
        got.actions.map((a) => ({ kind: a.kind, recipients: [...a.recipients], detail: a.detail })),
        want.actions,
        `${where}: actions`,
      );
      decisions++;
    });
  });
  assert.equal(decisions, 6463);
  t.diagnostic(
    `conformance: ${decisions} decisions in ${cases.sessions.length} sessions, largest difference ${worst}`,
  );
});

test("guard rules hold on hand-made inputs", () => {
  const config = configFromJson(cases.sessions[0].config);
  const readings = {
    sound: { available: true, llr: 0 },
    movement: { available: true, llr: 0 },
    route: { available: true, llr: 0 },
  };
  const contacts = [
    { id: "alice", accepted: true },
    { id: "bob", accepted: false },
  ];
  const [, sos] = step(initialState(), { timeS: 5, experts: readings, manualSos: true, contacts }, config);
  assert.equal(sos.level, Level.L2);
  assert.deepEqual([...sos.actions.find((a) => a.kind === "alert_contacts").recipients], ["alice"]);
  const [, plain] = step(initialState(), { timeS: 5, experts: readings, contacts }, config);
  assert.ok(plain.level < Level.L4);
  const [, confirmed] = step(initialState(), { timeS: 5, experts: readings, humanConfirmation: true }, config);
  assert.equal(confirmed.level, Level.L4);
});

test("bad inputs are refused", () => {
  const config = configFromJson(cases.sessions[0].config);
  const experts = { sound: { available: true, llr: 0 } };
  assert.throws(() => step(initialState(), { timeS: 5, experts: { wind: { available: true, llr: 1 } } }, config), /unknown experts/);
  assert.throws(() => step(initialState(), { timeS: 5, experts: { sound: { available: true, llr: NaN } } }, config), /non-finite/);
  const [later] = step(initialState(), { timeS: 10, experts }, config);
  assert.throws(() => step(later, { timeS: 5, experts }, config), /back in time/);
  assert.throws(() => configFromJson({ ...cases.sessions[0].config, thresholds: undefined }), /thresholds/);
});
