// Spoken answers in Kannada (a trial) and contradictory sentences: a negation is never taken as "okay" or as
// "help"; help and "no help" together are asked about, with the help options open.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { decide } from "../src/assistant/decide.js";
import { recogniser } from "../src/assistant/requests.js";
import { contradicts, meaning } from "../src/session/check-answers.js";

const REQUESTS = JSON.parse(readFileSync(new URL("../src/assistant/requests.json", import.meta.url), "utf8"));
const recognise = recogniser(REQUESTS);

test("Kannada answers to a check-in", () => {
  assert.equal(meaning("ನಾನು ಚೆನ್ನಾಗಿದ್ದೇನೆ"), "okay");
  assert.equal(meaning("ಹೌದು, ಸರಿ"), "okay");
  assert.equal(meaning("ಸಹಾಯ ಬೇಕು"), "help");
  assert.equal(meaning("ನಾನು ಚೆನ್ನಾಗಿಲ್ಲ"), "help");
  assert.equal(meaning("ಯಾರೋ ನನ್ನನ್ನು ಹಿಂಬಾಲಿಸುತ್ತಿದ್ದಾರೆ"), "following");
  assert.equal(meaning("ಬಸ್ ಹಿಡಿಯುತ್ತಿದ್ದೇನೆ"), "bus");
});

test("a Kannada negation is never okay and never help: it is asked again", () => {
  for (const said of ["ಸಹಾಯ ಬೇಡ", "ಅಪಾಯ ಇಲ್ಲ", "ಯಾರೂ ಹಿಂಬಾಲಿಸುತ್ತಿಲ್ಲ", "ಪರವಾಗಿಲ್ಲ", "ಎಲ್ಲಾ ಸರಿ", "ನಾನು ಚೆನ್ನಾಗಿದ್ದೇನೆ ಅಲ್ಲ"]) {
    assert.equal(meaning(said), null, said);
  }
});

test("help and no help together are asked about, during a check-in and outside one", () => {
  for (const said of ["I don't need help", "I do not need help, I am fine", "ಸಹಾಯ ಬೇಡ", "ಅಪಾಯ ಇಲ್ಲ"]) assert.ok(contradicts(said), said);
  assert.deepEqual(decide("I don't need help", recognise, { asked: true }), { kind: "clarify" });
  assert.deepEqual(decide("I don't need help", recognise), { kind: "clarify" });
  assert.deepEqual(decide("I need help", recognise, { asked: true }), { kind: "help" });
  assert.deepEqual(decide("ಸಹಾಯ ಬೇಕು", recognise, { asked: true }), { kind: "help" });
  assert.deepEqual(decide("Call 112", recognise), { kind: "help" });
});
