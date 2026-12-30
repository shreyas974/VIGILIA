// The decision scoring on the made-up journeys: every journey has an expectation, and no system ever sends
// a request without the person's press unless they switched the countdown on.
import assert from "node:assert/strict";
import { test } from "node:test";

import { score } from "../scripts/decision-eval.mjs";

for (const which of ["old", "new"]) {
  test(`${which}: nothing is sent without a press, and the person's own request goes out`, () => {
    const result = score(which);
    assert.equal(result.sentWithoutPress, 0);
    assert.equal(result.ownRequestsSent, true);
    assert.equal(result.journeys, 13);
  });
}
