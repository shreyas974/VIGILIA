// Everything the companion can say or show by itself has Kannada (not yet checked by a speaker).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { answerTo } from "../src/assistant/answers.js";
import { KN, KN_PATTERNS } from "../src/i18n-kn.js";

const sentences = (text) => text.split(/(?<=[.!?”]|\w \S[^.!?:]*:)(?<!\b(?:St|Dr|Sri|Smt|Mr|Mrs|[A-Z])\.)\s+(?=[“A-Z])/).filter(Boolean); // as in ../src/assistant/view.js

const known = (text) => text in KN || KN_PATTERNS.some(([p]) => p.test(text));
const FILES = ["tools.js", "core.js", "ahead.js", "panel.js", "strip.js", "view.js", "answers.js", "manner.js", "dictate.js"];
const WALK = { timeS: 300, concern: { state: "routine", signs: [], sensors: { sound: true, location: false }, reliability: "limited", trend: { is: "steady", why: null }, confidence: { level: "medium", why: [{ what: "missing", sensor: "location" }] } }, sensors: {}, lastCheck: null };
/** Said to code, never to a person. */
const INNER = /^(?:NotAllowedError|Enter|Escape|The person is not on a journey, and nothing is being monitored\.|The device is (?:on|off)line\.|The trusted contacts are not known\.)$/;

/** Every text in a file; `${…}` stands as "7", which the patterns must take as a number or a name. */
function texts(file) {
  const code = readFileSync(new URL(`../src/assistant/${file}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const plain = [...code.matchAll(/"([A-Z“][^"\\\n]*[a-z][^"\n]*)"/g)].map((m) => m[1]);
  const shown = [...code.matchAll(/>([^<>`${}]*[a-z]{3}[^<>`${}]*)</g)].map((m) => m[1].trim()).filter((t) => /^[A-Z]/.test(t));
  return [...plain, ...shown].filter((t) => !INNER.test(t)).flatMap(sentences);
}

test("every fixed sentence of the companion has Kannada", () => {
  const missing = FILES.flatMap((file) => texts(file).filter((text) => !known(text)).map((text) => `${file}: ${text}`));
  assert.deepEqual(missing, []);
});

test("sentences with names and numbers have Kannada", () => {
  const made = [
    "The nearest hospital on the map is Bowring Hospital, 900 m away.", "The nearest hospital on the map is St. John's Hospital, 900 m away.", "The next one is Unnamed pharmacy, 1.2 km away.", "Yes: Bowring Hospital, about 300 m off your route.",
    "No. The map shows no police station within 1 km of your route.", "There is no pharmacy on the map near you.", "This device knows your position only to about 3 km, so I can't say which is nearest.",
    "Home is about 25 minutes on foot, 2 km.", "Jayanagar is about 1 minute on foot, 80 m.", "Jayanagar is set as your destination.", "I could not work out a way to Jayanagar.",
    "I don't know where your home is yet.", "I have no place called “Xyz” on my map. Which area, bus stop or metro station is it near?", "Which area, bus stop or metro station is it near? To keep it, say “remember this: my home is near” and the name.",
    "I'll ask how you are in 10 minutes.", "I'll ask how you are 10 minutes after you start.", "It is 24 °C in Bengaluru.", "The chance of rain in the next three hours is 10%.", "That reading is 50 minutes old.",
    "2 accepted, 1 still invited.", "Opening Contacts.", "I'll call you Asha.", "Kept: your home is Jayanagar.", "You asked me to remember 2 things.", "Good evening.", "Good morning, Asha.",
    "1 help request is waiting for you in Contacts.", "It is 24 °C in Bengaluru, and the chance of rain in the next three hours is 10%.", "Asha is now your trusted contact.", "Seen by 2 contacts.", "25 min", "5 min ago",
  ];
  assert.deepEqual(made.flatMap(sentences).filter((text) => !known(text)), []);
  for (const say of [answerTo("status", { journey: WALK, online: true }), answerTo("why", { journey: WALK }), answerTo("help", { contacts: { accepted: 2, pending: 0 } })]) assert.deepEqual(sentences(say.text).filter((text) => !known(text)), []);
});
