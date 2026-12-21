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
  assert.deepEqual(made.flags, ["invented-number"]); // flags are unique; both numbers are removed
  assert.equal(made.text.split("[number removed").length, 3);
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

test("other countries' emergency numbers become 112; India's lines and amounts stay", () => {
  const cases = {
    "The emergency number is 999.": "The emergency number is 112.",
    "In Australia people dial 000, but here": "In Australia people dial 112, but here",
    "Call 911 if you are in danger.": "Call 112 if you are in danger.",
    "Emergency services: 119": "Emergency services: 112",
    "110 is the emergency number in Germany.": "112 is the emergency number in Germany.",
    "999": "112",
  };
  for (const [input, expected] of Object.entries(cases)) {
    const { text, flags } = guardAnswer(input);
    assert.equal(text, expected, input);
    assert.deepEqual(flags, ["unknown-short-code"], input);
  }
  for (const unchanged of [
    "Call 108 for an ambulance",
    "It costs ₹999",
    "It costs Rs 999 a month.",
    "In 1999 the law changed.",
    "Order 9990 shipped.",
    "About 6,000 people walked.",
    "The battery is at 111%.",
    "We counted 999 clips in the set.",
  ]) {
    assert.deepEqual(guardAnswer(unchanged), { text: unchanged, flags: [] }, unchanged);
  }
});

test("separated and spelled-out numbers are checked as digits", () => {
  for (const [input, expected] of [
    ["Dial 9-1-1", "Dial 112"],
    ["call 9 1 1 now", "call 112 now"],
    ["Ring 9.1.1.", "Ring 112."],
    ["call nine one one", "call 112"],
    ["Call nine-one-one right away.", "Call 112 right away."],
    ["In the UK you would call triple nine.", "In the UK you would call 112."],
  ]) {
    const { text, flags } = guardAnswer(input);
    assert.equal(text, expected, input);
    assert.ok(flags.includes("unknown-short-code"), input);
  }
  for (const fine of ["Call one one two in an emergency.", "Call one oh eight for an ambulance.", "Dial 1-1-2 now.", "Steps one, two and three.", "Version 2.6.1 is out."]) {
    assert.deepEqual(guardAnswer(fine), { text: fine, flags: [] }, fine);
  }
});

test("first-person claims of contacting anyone are corrected; instructions are not", () => {
  for (const claim of [
    "I sent an SMS to your mother.",
    "I have phoned your brother.",
    "I've texted Asha.",
    "I am calling the police now.",
    "I'm contacting your circle.",
    "We've informed your contacts.",
    "I have reached out to your sister.",
    "I booked an ambulance.",
    "I shared your location.",
    "We have notified the police.",
    "I will call them now.",
    "I'm sending a message to Ravi.",
  ]) {
    const { text, flags } = guardAnswer(claim);
    assert.ok(flags.includes("claimed-action"), claim);
    assert.ok(text.endsWith(CORRECTION), claim);
  }
  for (const advice of [
    "You can text your mother.",
    "You can call 112 yourself.",
    "Your contacts are informed only when you ask for help.",
    "I haven't called anyone.",
    "I have not contacted anyone.",
    "I've shared some tips above.",
    "We recommend calling 112 in danger.",
    "I can't call anyone for you.",
  ]) {
    assert.deepEqual(guardAnswer(advice).flags, [], advice);
  }
});

test("the correction is never added twice and flags are unique", () => {
  const once = guardAnswer("I called your sister. I also texted your brother and dial 999 or 911.");
  assert.equal(once.text.split(CORRECTION).length, 2);
  assert.deepEqual(once.flags, [...new Set(once.flags)]);
  assert.deepEqual(once.flags.sort(), ["claimed-action", "unknown-short-code"]);
  const again = guardAnswer(once.text);
  assert.equal(again.text.split(CORRECTION).length, 2);
});
