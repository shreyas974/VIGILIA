// Safety properties P1-P9 of the browser engine (protocol v1.3, section 11), as seeded property
// tests mirroring tests/test_engine_properties.py.
//
// SYNTHETIC DATA: every session is drawn from a seeded generator. Local runs use 2,000 sessions
// per property and configuration; CI sets VIGILIA_PROPERTY_EXAMPLES=100000.

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { belief, step } from "../src/engine.js";
import { recipients } from "../src/guard.js";
import { Level, Reason, configFromJson, initialState } from "../src/types.js";
import { engineCases, tunedConfigJson } from "./reference.js";

const EXAMPLES = Number(process.env.VIGILIA_PROPERTY_EXAMPLES ?? 2000);
const SEED = 20261113;
// The three reference configurations (sessions 0-2 cycle through them) and the tuned one. The third
// starts near the alert thresholds, so silence alone can reach them and P3's cap is exercised.
const reference = engineCases().sessions;
const CONFIGS = {
  "initial settings": configFromJson(reference[0].config),
  "fast leak, low persistence": configFromJson(reference[1].config),
  "high base risk, high persistence": configFromJson(reference[2].config),
  "tuned settings (engine_v1)": configFromJson(tunedConfigJson()),
};

/** Small, fast, seeded generator (mulberry32). */
function generator(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const integer = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
  const pick = (items) => items[integer(0, items.length - 1)];
  // Edges as well as the middle, as Hypothesis would try them.
  const uniform = (lo, hi) => (next() < 0.1 ? pick([lo, hi, 0 >= lo && 0 <= hi ? 0 : lo]) : lo + next() * (hi - lo));
  return { next, integer, pick, uniform, boolean: () => next() < 0.5 };
}

function contactsOf(rng) {
  return Array.from({ length: rng.integer(0, 4) }, () => ({
    id: Array.from({ length: rng.integer(1, 3) }, () => rng.pick([..."abcdef"])).join(""),
    accepted: rng.boolean(),
  }));
}

/** A session of updates 1-15 s apart (30-120 s for a quiet session, so silence can build). */
function session(
  rng,
  experts,
  { allowExplicit = true, nonpositive = false, quiet = false, maxSteps = 30 } = {},
) {
  const people = contactsOf(rng);
  const replies = [...new Array(8).fill(null), "ok", ...(allowExplicit ? ["help"] : [])];
  const gaps = quiet ? [30, 60, 120] : [1, 5, 5, 5, 15];
  const updates = [];
  let t = 0;
  for (let n = rng.integer(1, maxSteps); n > 0; n--) {
    t += rng.pick(gaps);
    const readings = {};
    for (const name of experts) {
      const llr = rng.uniform(-6, 6);
      readings[name] = { available: rng.boolean(), llr: nonpositive ? Math.min(llr, 0) : llr };
    }
    updates.push({
      timeS: t,
      experts: readings,
      placeRelativeRisk: Math.exp(rng.uniform(Math.log(0.05), Math.log(20))),
      reply: rng.pick(replies),
      humanConfirmation: allowExplicit && rng.integer(0, 40) === 0,
      manualSos: allowExplicit && rng.integer(0, 40) === 0,
      sessionEnd: null,
      contacts: people,
    });
  }
  return updates;
}

function run(updates, config, state = initialState()) {
  const out = [];
  for (const update of updates) {
    let decision;
    [state, decision] = step(state, update, config);
    out.push([state, decision]);
  }
  return out;
}

function stateBefore(updates, index, config) {
  return index ? run(updates.slice(0, index), config).at(-1)[0] : initialState();
}

for (const [label, config] of Object.entries(CONFIGS)) {
  const experts = config.experts;
  const forAll = (name, property) =>
    test(name, () => {
      const rng = generator(SEED);
      for (let i = 0; i < EXAMPLES; i++) property(rng);
    });

  describe(`safety properties, ${label}`, () => {
    forAll("P1: L4 only with a human confirmation", (rng) => {
      const updates = session(rng, experts);
      run(updates, config).forEach(([, d], i) => {
        if (d.level === Level.L4) assert.ok(updates[i].humanConfirmation);
      });
    });

    forAll("P2: manual SOS alerts the contacts in the same update", (rng) => {
      const updates = session(rng, experts);
      const index = rng.integer(0, updates.length - 1);
      updates[index] = { ...updates[index], manualSos: true };
      const [, d] = run(updates, config)[index];
      const alert = d.actions.find((a) => a.kind === "alert_contacts");
      assert.ok(alert);
      assert.deepEqual([...alert.recipients], recipients(updates[index].contacts));
      assert.ok(d.level >= Level.L2);
    });

    test("P3: silence alone never reaches L2", () => {
      const rng = generator(SEED);
      let capped = 0;
      for (let i = 0; i < EXAMPLES; i++) {
        const quiet = i % 2 === 1;
        const updates = session(rng, experts, { allowExplicit: false, nonpositive: true, quiet });
        for (const [, d] of run(updates, config)) {
          assert.ok(d.level <= Level.L1);
          assert.ok(!d.actions.some((a) => a.kind === "alert_contacts"));
          if (d.reason === Reason.SILENCE_CAP) capped++;
        }
      }
      if (config.baseLogOdds >= config.thresholds.l2) {
        assert.ok(capped > 0, "the silence cap was never exercised");
      }
    });

    forAll("P4: more evidence never lowers the risk", (rng) => {
      const updates = session(rng, experts);
      const index = rng.integer(0, updates.length - 1);
      const expert = rng.pick(experts);
      const boost = rng.uniform(0, 5);
      const reading = updates[index].experts[expert];
      const stronger = [...updates];
      stronger[index] = {
        ...updates[index],
        experts: { ...updates[index].experts, [expert]: { ...reading, llr: reading.llr + boost } },
      };
      const weak = run(updates, config);
      run(stronger, config).forEach(([, high], i) => {
        assert.ok(high.logOdds >= weak[i][1].logOdds - 1e-9);
      });
    });

    forAll("P5: a higher risk never selects a lower level", (rng) => {
      const updates = session(rng, experts, { allowExplicit: false });
      const index = rng.integer(0, updates.length - 1);
      const state = stateBefore(updates, index, config);
      const update = updates[index];
      const factor = rng.uniform(1, 50);
      const [, low] = step(state, update, config);
      const [, high] = step(state, { ...update, placeRelativeRisk: update.placeRelativeRisk * factor }, config);
      assert.ok(high.logOdds >= low.logOdds);
      assert.ok(high.level >= low.level);
    });

    forAll("P6: a missing sensor adds nothing and never narrows the interval", (rng) => {
      const updates = session(rng, experts);
      const index = rng.integer(0, updates.length - 1);
      const expert = rng.pick(experts);
      const state = stateBefore(updates, index, config);
      const base = updates[index];
      const present = { ...base, experts: { ...base.experts, [expert]: { available: true, llr: 0 } } };
      const missing = {
        ...base,
        experts: { ...base.experts, [expert]: { available: false, llr: rng.uniform(-6, 6) } },
      };
      const [sPresent, dPresent] = step(state, present, config);
      const [sMissing, dMissing] = step(state, missing, config);
      assert.ok(Math.abs(dMissing.logOdds - dPresent.logOdds) <= 1e-12);
      assert.deepEqual(sMissing.evidence, sPresent.evidence);
      assert.ok(dMissing.pLow <= dPresent.pLow + 1e-15);
      assert.ok(dMissing.pHigh >= dPresent.pHigh - 1e-15);
      const gone = Object.fromEntries(Object.entries(base.experts).filter(([k]) => k !== expert));
      assert.ok(
        belief(state, { ...base, experts: gone }, config).halfWidth >= belief(state, present, config).halfWidth,
      );
    });

    forAll("P7: monitoring loss is always reported", (rng) => {
      const updates = session(rng, experts, { maxSteps: 40 });
      const end = rng.pick([null, "user", "unexpected"]);
      updates[updates.length - 1] = { ...updates.at(-1), sessionEnd: end };
      const results = run(updates, config);
      for (const expert of experts) {
        let lastSeen = 0;
        let reported = false;
        updates.forEach((update, i) => {
          if (update.experts[expert].available) {
            [lastSeen, reported] = [update.timeS, false];
            return;
          }
          reported ||= results[i][1].actions.some(
            (a) => a.kind === "notify_monitoring_loss" && a.detail === expert,
          );
          if (update.timeS - lastSeen > config.monitoringLossS) {
            assert.ok(reported, `${expert} unavailable since ${lastSeen} not reported`);
          }
        });
      }
      const lost = results.at(-1)[1].actions.some((a) => a.kind === "notify_session_lost");
      assert.equal(lost, end === "unexpected");
    });

    forAll("P8: every decision is logged with its inputs and a reason", (rng) => {
      const updates = session(rng, experts);
      run(updates, config).forEach(([, d], i) => {
        assert.equal(d.update, updates[i]);
        assert.ok(Object.values(Reason).includes(d.reason));
        assert.deepEqual(d.contributions.map(([name]) => name), ["base", "place", ...experts, "silence"]);
        const total = d.contributions.reduce((sum, [, value]) => sum + value, 0);
        assert.ok(Math.abs(total - d.logOdds) <= Math.max(1e-9, 1e-12 * Math.abs(d.logOdds)));
      });
    });

    forAll("P9: alerts only reach accepted contacts", (rng) => {
      const updates = session(rng, experts);
      run(updates, config).forEach(([, d], i) => {
        const accepted = new Set(updates[i].contacts.filter((c) => c.accepted).map((c) => c.id));
        for (const a of d.actions) for (const r of a.recipients) assert.ok(accepted.has(r));
      });
    });
  });
}
