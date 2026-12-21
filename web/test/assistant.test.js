// The checks on assistant answers (web/src/assistant-guard.js): claimed actions get a correction,
// invented phone numbers are removed, and real emergency lines and page-shown numbers stay.

import { test } from "node:test";
import assert from "node:assert/strict";

import { CORRECTION, EMERGENCY_NUMBERS, guardAnswer } from "../src/assistant-guard.js";

test("claims of acting get a plain correction; advice does not", () => {
  for (const claim of [
    "I have alerted your contacts.",
    "I've just called 112 for you.",
    "I'll notify Asha now.",
    "Let me call the police.",
    "I've shared your location with your sister.",
    "I sent an alert to your circle.",
  ]) {
    const { text, flags } = guardAnswer(claim);
    assert.ok(flags.includes("claimed-action"), claim);
    assert.ok(text.endsWith(CORRECTION), claim);
  }
  for (const advice of [
    "I will explain the levels.",
    "I'll share some tips for walking at night.",
    "Tap Contacts to invite someone.",
    "VIGILIA records times, levels and reasons only.",
    "I can't call anyone for you.",
  ]) {
    assert.deepEqual(guardAnswer(advice).flags, [], advice);
  }
});

test("invented phone numbers are removed; emergency lines and page-shown numbers stay", () => {
  const made = guardAnswer("Call Sharada Hospital on 080 2773 4567 or +91 98765 43210.");
  assert.equal(made.flags.filter((f) => f === "invented-number").length, 2);
  assert.doesNotMatch(made.text, /2773|98765/);

  const shown = guardAnswer("Call +91 98765 43210.", { allowed: ["098765 43210"] });
  assert.deepEqual(shown.flags, []);

  for (const code of Object.keys(EMERGENCY_NUMBERS)) {
    assert.deepEqual(guardAnswer(`Call ${code} now.`).flags, [], code);
  }
  const unknown = guardAnswer("Dial 1090 for help.");
  assert.equal(unknown.text, "Dial 112 for help.");
});

test("ordinary numbers are left alone", () => {
  for (const ok of ["A session lasts 10 minutes.", "The walk is 2.6 km.", "6,463 decisions matched.", "Level L4 at 12:30.", "In 2026 and 2027."]) {
    assert.deepEqual(guardAnswer(ok), { text: ok, flags: [] }, ok);
  }
});
