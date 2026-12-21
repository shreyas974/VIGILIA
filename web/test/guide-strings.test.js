// The Guide's own English and Kannada dictionary (web/src/guide/strings.js): every key exists in
// both languages, the Kannada is Kannada, emergency numbers survive translation, and no prompt asks
// people to say private details.

import { test } from "node:test";
import assert from "node:assert/strict";

import { STRINGS, say } from "../src/guide/strings.js";
import { CARDS } from "../src/guide/intents.js";

const KANNADA = /[ಀ-೿]/;

test("English and Kannada have the same keys, and Kannada entries are Kannada", () => {
  assert.deepEqual(Object.keys(STRINGS.kn).sort(), Object.keys(STRINGS.en).sort());
  for (const [key, kn] of Object.entries(STRINGS.kn)) {
    assert.equal(typeof kn, "string", key);
    assert.ok(kn.trim(), key);
    if (/[a-z]{3}/i.test(STRINGS.en[key]) && !/^(VIGILIA|English)$/.test(STRINGS.en[key])) assert.match(kn, KANNADA, key);
  }
});

test("every card has a label, a one-line picture caption and a spoken prompt", () => {
  for (const lang of ["en", "kn"]) {
    for (const card of CARDS) {
      for (const part of ["card", "line", "say"]) assert.ok(STRINGS[lang][`${part}.${card}`], `${lang} ${part}.${card}`);
    }
  }
});

test("emergency numbers are kept in both languages", () => {
  for (const [key, en] of Object.entries(STRINGS.en)) {
    for (const n of en.match(/\b(112|108|181)\b/g) ?? []) assert.ok(STRINGS.kn[key].includes(n), `${key}: ${n} lost`);
  }
  assert.match(STRINGS.en["emergency.read"], /112/);
});

test("no prompt asks people to say passwords, numbers or personal details", () => {
  const asking = /\b(say|tell|speak)\b[^.]*\b(password|phone number|number|address|name|email|pin|otp)\b/i;
  for (const [key, en] of Object.entries(STRINGS.en)) assert.doesNotMatch(en, asking, key);
});

test("say() falls back to English and then to the key", () => {
  assert.equal(say("kn", "card.home"), STRINGS.kn["card.home"]);
  assert.equal(say("xx", "card.home"), STRINGS.en["card.home"]);
  assert.equal(say("en", "missing.key"), "missing.key");
});

test("the guide never calls itself a demo (the landing page must not)", () => {
  for (const lang of ["en", "kn"]) for (const value of Object.values(STRINGS[lang])) assert.doesNotMatch(value, /demo/i);
});
