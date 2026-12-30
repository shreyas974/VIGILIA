// The response-aware decision: what it adds to decision.js, and what it keeps.
import assert from "node:assert/strict";
import { test } from "node:test";

import { LASTING_S, REMEMBER_S, ResponseAware } from "../src/session/response-aware.js";

const sign = (kind, forS = 60, strength = 1) => ({ kind, forS, strength });
const concern = (signs, more = {}) => ({ timeS: 0, signs, ask: true, causes: new Set(signs.map((s) => s.kind)).size, askForS: 60, because: "together", trend: { is: "steady" }, confidence: { level: "high" }, ...more });

test("silence and one indirect sign never become an offer; a strong distress sound still can", () => {
  const steps = new ResponseAware();
  assert.equal(steps.mayOffer(concern([sign("route", 600, 2)], { because: "strong" })), false);
  assert.equal(steps.mayOffer(concern([sign("stop", 400)])), false);
  assert.equal(steps.mayOffer(concern([sign("sound", 5, 2)], { because: "strong" })), true);
  assert.equal(steps.mayOffer(concern([sign("running"), sign("sound")])), true);
});

test("a lasting sign may be asked about; a short one may not", () => {
  const steps = new ResponseAware();
  assert.equal(steps.alsoAsk(concern([sign("stop", LASTING_S)])), true);
  assert.equal(steps.alsoAsk(concern([sign("stop", LASTING_S - 5)])), false);
});

test("after an answer the same signs are not asked about again for a while; a new kind is", () => {
  const steps = new ResponseAware();
  const bus = concern([sign("running", 200)]);
  steps.update(100, bus);
  steps.asked(100);
  steps.okay(110);
  assert.equal(steps.worth({ ...bus, timeS: 200 }), false);
  assert.equal(steps.worth({ ...bus, timeS: 110 + REMEMBER_S + 5 }), true);
  assert.equal(steps.worth(concern([sign("running", 200), sign("sound")], { timeS: 200 })), true);
});

test("candidate: an answered sign is not asked about again while it lasts; a new kind still is", async () => {
  const { ResponseAwareEpisodes } = await import("../src/session/response-aware.js");
  const steps = new ResponseAwareEpisodes();
  steps.seen = { signs: [{ kind: "route", forS: 200 }] };
  steps.answered = null;
  steps.okay(300);
  assert.equal(steps.covered({ signs: [{ kind: "route", forS: 900 }] }, 1000), true, "the same route change, 700 s later");
  assert.equal(steps.covered({ signs: [{ kind: "route", forS: 30 }] }, 1000), false, "it stopped and started again");
  assert.equal(steps.covered({ signs: [{ kind: "route", forS: 900 }, { kind: "stop", forS: 200 }] }, 1000), false, "a new kind");
});

test("candidate, development half only: fewer questions, the same decisions, no help missed", async () => {
  const { score, grid } = await import("../scripts/decision-eval.mjs");
  const was = score("response", grid("development")), now = score("response-episodes", grid("development"));
  const asked = (s) => s.rows.reduce((t, r) => t + r.questions, 0);
  assert.ok(asked(now) < asked(was));
  assert.deepEqual(now.rows.map((r) => r.got), was.rows.map((r) => r.got));
  assert.ok(now.missedInterventionRate <= was.missedInterventionRate);
  assert.equal(now.sentWithoutPress, 0);
});
