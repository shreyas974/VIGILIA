// The decision scoring on the made-up journeys: every journey has an expectation, and no system ever sends
// a request without the person's press unless they switched the countdown on.
import assert from "node:assert/strict";
import { test } from "node:test";

import { ORIGINAL, grid, score } from "../scripts/decision-eval.mjs";
import { SYSTEMS } from "./scripted.js";
import { SCENARIOS, expected } from "./scenarios.js";

for (const which of SYSTEMS) {
  test(`${which}: nothing is sent without a press, and the person's own request goes out`, () => {
    for (const set of [ORIGINAL, grid("development"), grid("held-out")]) {
      const result = score(which, set);
      assert.equal(result.sentWithoutPress, 0);
      assert.equal(result.ownRequestsSent, true);
    }
    assert.equal(score(which).journeys, 13);
  });
}

test("the grid has 62 journeys, half held out, and its rule never asks for more than the signs say", () => {
  assert.equal(SCENARIOS.length, 62);
  assert.equal(SCENARIOS.filter((j) => j.half === "held-out").length, 31);
  assert.equal(expected({ sign: "one loud sound", answer: "no answer" }), "none");
  assert.equal(expected({ sign: "lasting route change", answer: "no answer" }), "check");
  assert.equal(expected({ sign: "run, distress sound, stop", answer: "no answer" }), "offer");
  assert.equal(expected({ sign: "long stop", answer: "says someone follows" }), "offer");
});
