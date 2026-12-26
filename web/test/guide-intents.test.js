// The Guide's local intent routing (web/src/guide/intents.js): simple English and Kannada phrases
// open one of six allowlisted screens, danger words always show the 112 card first, unknown phrases
// offer the choices again, and requests to act (share, call, delete, allow) never act.

import { test } from "node:test";
import assert from "node:assert/strict";

import { CARDS, ROUTES, isAllowedRoute, redactTranscript, routeIntent } from "../src/guide/intents.js";

const ALLOWED = new Set(["/app", "/session", "/contacts", "/nearby", "/activity", "/settings"]);

test("the route allowlist is exactly the six guide screens", () => {
  assert.deepEqual(new Set(Object.values(ROUTES)), ALLOWED);
  assert.deepEqual(CARDS, ["home", "walk", "contacts", "nearby", "activity", "settings"]);
  assert.ok(Object.isFrozen(ROUTES));
  for (const path of ALLOWED) assert.ok(isAllowedRoute(path), path);
  for (const path of ["/login", "https://example.com/app", "//evil.test", "/app?x=1", "/settings/delete", "javascript:alert(1)", "", null]) {
    assert.equal(isAllowedRoute(path), false, String(path));
  }
});

test("English phrases open the matching screen", () => {
  const cases = {
    "go home": "home",
    "open the main page": "home",
    "I want to start a walk": "walk",
    "prepare a check-in": "walk",
    "my trusted contacts": "contacts",
    "invite my family": "contacts",
    "hospital near me": "nearby",
    "find a police station": "nearby",
    "show my activity": "activity",
    "what happened before, my history": "activity",
    "change the language": "settings",
    "open settings": "settings",
  };
  for (const [phrase, intent] of Object.entries(cases)) {
    const result = routeIntent(phrase);
    assert.equal(result.kind, "go", phrase);
    assert.equal(result.intent, intent, phrase);
    assert.equal(result.route, ROUTES[intent], phrase);
  }
});

test("Kannada phrases open the matching screen", () => {
  const cases = {
    "ಮುಖಪುಟ ತೆರೆಯಿರಿ": "home",
    "ನಡಿಗೆ ಆರಂಭಿಸಿ": "walk",
    "ನನ್ನ ಸಂಪರ್ಕಗಳು": "contacts",
    "ಹತ್ತಿರದ ಆಸ್ಪತ್ರೆ": "nearby",
    "ಹಿಂದಿನ ಚಟುವಟಿಕೆ": "activity",
    "ಭಾಷೆ ಬದಲಿಸಿ": "settings",
  };
  for (const [phrase, intent] of Object.entries(cases)) {
    const result = routeIntent(phrase);
    assert.equal(result.kind, "go", phrase);
    assert.equal(result.intent, intent, phrase);
  }
});

test("danger words show the 112 card before anything else, in both languages", () => {
  for (const phrase of ["help me", "Someone is following me", "call 112", "emergency at the police station", "send SOS", "ತುರ್ತು", "ನನಗೆ ಅಪಾಯ", "bachao"]) {
    const result = routeIntent(phrase);
    assert.equal(result.kind, "emergency", phrase);
    assert.equal(result.route, undefined, `${phrase}: the 112 card never navigates`);
  }
});

test("requests to act are explained at their own screen, never carried out", () => {
  const cases = {
    "share my location with my sister": ["walk", "share"],
    "delete my account": ["settings", "delete"],
    "allow the microphone": ["settings", "permission"],
    "call my mother": ["contacts", "call"],
  };
  for (const [phrase, [intent, note]] of Object.entries(cases)) {
    const result = routeIntent(phrase);
    assert.equal(result.kind, "go", phrase);
    assert.equal(result.intent, intent, phrase);
    assert.equal(result.note, note, phrase);
    for (const value of Object.values(result)) assert.notEqual(typeof value, "function", phrase);
    assert.ok(isAllowedRoute(result.route), phrase);
  }
});

test("an ordinary call request is a neutral trusted-contacts card, never the 112 card", () => {
  for (const phrase of ["call my mother", "ring my sister", "phone my friend", "dial my father"]) {
    assert.deepEqual(routeIntent(phrase), { kind: "go", intent: "contacts", route: ROUTES.contacts, note: "call" }, phrase);
  }
});

test("only emergency lines show the 112 card, and it keeps the call note", () => {
  for (const phrase of ["call 112", "call police", "call the police", "please call an ambulance"]) {
    assert.deepEqual(routeIntent(phrase), { kind: "emergency", note: "call" }, phrase);
  }
});

test("unknown or empty phrases offer the six choices and take no action", () => {
  for (const phrase of ["banana", "asdf qwer", "ಬಾಳೆಹಣ್ಣು"]) {
    const result = routeIntent(phrase);
    assert.equal(result.kind, "choose", phrase);
    assert.deepEqual(result.choices, CARDS, phrase);
    assert.equal(result.route, undefined, phrase);
  }
  for (const empty of ["", "   ", null, undefined]) assert.equal(routeIntent(empty).kind, "empty");
});

test("a question gets an answer and a 'where' is pointed at, and neither opens or does anything", () => {
  const answers = {
    "what is the weather": "weather", "will it rain": "weather", "ಹವಾಮಾನ": "weather",
    "when does it get dark": "light", "is it safe to walk now": "walk", "what's new": "now",
    "are you recording me": "private", "who sees my help request": "requests",
    "what happens if I don't answer": "checkin", "what can you do": "you",
  };
  for (const [phrase, topic] of Object.entries(answers)) assert.deepEqual(routeIntent(phrase), { kind: "answer", topic }, phrase);
  const things = { "where do I add a contact": "addContact", "how do I start a walk": "startWalk", "where is dark mode": "theme", "how can I delete my account": "deleteAccount" };
  for (const [phrase, target] of Object.entries(things)) assert.deepEqual(routeIntent(phrase), { kind: "point", target }, phrase);
  assert.equal(routeIntent("open my contacts").kind, "go", "an order is not a question");
  assert.equal(routeIntent("is it safe, someone is following me").kind, "emergency", "danger comes first");
});

test("two different screens in one phrase is not a guess: both are offered", () => {
  const result = routeIntent("contacts or settings");
  assert.equal(result.kind, "choose");
  assert.deepEqual(result.choices, ["contacts", "settings"]);
});

test("a heard phrase hides long numbers but keeps emergency lines", () => {
  assert.equal(redactTranscript("my number is 98765 43210"), "my number is ••• •••");
  assert.equal(redactTranscript("call 112 or 108"), "call 112 or 108");
  assert.equal(redactTranscript("pin 4321"), "pin •••");
  assert.equal(redactTranscript("go home"), "go home");
  assert.equal(redactTranscript("x".repeat(400)).length, 160);
  // Emails, Aadhaar-like numbers and query strings (audit, 21 Dec 2026).
  assert.equal(redactTranscript("my number is 9876543210 and email a@b.com"), "my number is ••• and email •••");
  assert.equal(redactTranscript("1234 5678 9012"), "•••");
  assert.equal(redactTranscript("aadhaar 123456789012 please"), "aadhaar ••• please");
  assert.equal(redactTranscript("call 112"), "call 112");
  assert.equal(redactTranscript("ring 108 or 1098"), "ring 108 or 1098");
  assert.equal(redactTranscript("mail ravi.k+walk@mail.example.co.in today"), "mail ••• today");
  assert.equal(redactTranscript("open https://maps.example.com/place?lat=12.9&lng=77.6 now"), "open maps.example.com now");
  assert.equal(redactTranscript("see example.org/a/b?id=7"), "see example.org");
  assert.equal(redactTranscript("see https://example.org/help"), "see https://example.org/help");
  assert.equal(redactTranscript("wait 5 minutes"), "wait 5 minutes");
  const cut = redactTranscript(`${"x ".repeat(76)}a.person@example.com`);
  assert.doesNotMatch(cut, /@|a\.person/);
});
