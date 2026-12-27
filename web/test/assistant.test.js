// The assistant: which request a sentence is (the same rules as voice/intents.py), and what it answers.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { answerTo, factsFor } from "../src/assistant/answers.js";
import { mayUseLocal, serviceStatus } from "../src/assistant/client.js";
import { recogniser } from "../src/assistant/requests.js";

const list = JSON.parse(readFileSync(new URL("../src/assistant/requests.json", import.meta.url), "utf8"));
const recognise = recogniser(list);
const EMPTY = { journey: null, contacts: { accepted: 1, pending: 0 }, micState: null, locationState: null, online: true };
const WALK = { timeS: 300, concern: { state: "routine", signs: [], sensors: { sound: true, location: false }, reliability: "limited", trend: { is: "steady", why: null }, confidence: { level: "medium", why: [{ what: "missing", sensor: "location" }] } }, asked: false, requested: false, sensors: { sound: true, location: true, motion: false }, lastCheck: null, sharing: false };

test("the example sentences are recognised as in the voice service", () => {
  assert.ok(list.examples.length > 20);
  for (const [sentence, name] of Array.isArray(list.examples) ? list.examples : Object.entries(list.examples)) assert.equal(recognise(sentence), name, sentence);
});

test("a place to find is not a cry for help, and a cry for help is not a place to find", () => {
  assert.equal(recognise("Where is the nearest police station?"), "police");
  assert.equal(recognise("Help me, where is the police station"), "help");
  assert.equal(recognise("someone is following me"), "help");
});

test("an answer never says that something was done, and nothing is sent without a press", () => {
  for (const name of Object.keys(list.requests)) for (const journey of [null, WALK]) {
    const { text, actions } = answerTo(name, { ...EMPTY, journey });
    assert.ok(text.length > 10, name);
    assert.doesNotMatch(text, /\b(I have|I've) (sent|called|told|shared)|help is on the way|you are safe/i, name);
    for (const action of actions) assert.ok(action.label && (action.href || action.press), name);
  }
  assert.match(answerTo("help", EMPTY).text, /112/);
  assert.equal(answerTo("help", EMPTY).actions[0].href, "tel:112");
  assert.match(answerTo("help", { ...EMPTY, contacts: null }).text, /could not check/);
});

test("without a journey it says so, and with one it names the level and the sensors that are missing", () => {
  assert.match(answerTo("status", EMPTY).text, /No journey/);
  assert.match(answerTo("status", { ...EMPTY, journey: WALK }).text, /Routine.*Confidence: medium. There is no position/);
  assert.match(answerTo("location", { ...EMPTY, journey: WALK }).text, /no steady position/);
  assert.match(factsFor(EMPTY), /not on a journey/);
});

test("the voice service is only ever looked for from a page on this computer", async () => {
  assert.equal(mayUseLocal("127.0.0.1"), true);
  for (const host of ["vigilia-skit.vercel.app", "vigilia-skit-2026.web.app", "127.0.0.1.example.com"]) {
    assert.equal(mayUseLocal(host), false);
    assert.deepEqual(await serviceStatus(host), { ready: false, problem: "hosted" });
  }
});
