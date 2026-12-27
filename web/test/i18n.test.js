// The Kannada dictionary (web/src/i18n-kn.js): every entry is Kannada, the number patterns work,
// and the main pages' text is covered.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { KN, KN_PATTERNS } from "../src/i18n-kn.js";
import { MEASURES, measuresTable, scriptedTable } from "../src/measures.js";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const KANNADA = /[ಀ-೿]/;

test("every entry is Kannada and keeps the numbers of its English", () => {
  for (const [english, kannada] of Object.entries(KN)) {
    assert.match(kannada, KANNADA, english);
    for (const n of english.match(/\d+(\.\d+)?/g) ?? []) assert.ok(kannada.includes(n), `${english}: number ${n} lost`);
    for (const code of ["112", "L1", "L4", "VIGILIA"]) if (english.includes(code)) assert.ok(kannada.includes(code), `${english}: ${code} lost`);
  }
});

test("text with numbers is translated by pattern", () => {
  const sample = (english) => {
    const hit = KN_PATTERNS.find(([p]) => p.test(english));
    return hit ? hit[1](...english.match(hit[0]).slice(1)) : null;
  };
  assert.equal(sample("3 check-ins"), "3 ಚೆಕ್-ಇನ್");
  assert.equal(sample("12 min"), "12 ನಿಮಿಷ");
  assert.equal(sample("Live · ±10 m · just now"), "ಲೈವ್ · ±10 m · ಈಗಷ್ಟೇ");
  assert.match(sample("Help request sent to 2 contacts in their VIGILIA app. They see it when VIGILIA is open; it is not an SMS or a call, so call 112 if you are in danger."), /112/);
  assert.match(sample("Help request sent to 1 of 3 contacts in their VIGILIA app; the others could not be reached. Sent is not seen, so call 112 if you are in danger."), /3 ರಲ್ಲಿ 1 .*112/);
  assert.match(sample("Nearest police station: Nelamangala Rural Police station, 5.4 km · Nearest hospital: BGS Medical College Hospital, 3.3 km"), /5\.4 km.*3\.3 km/);
  assert.match(sample("Asha asked for help. Open Contacts to see where they are; in an emergency, call 112."), /^Asha .*112/);
  assert.equal(sample("Location shared 5 min ago (3 updates), accurate to about 10 m."), "ಸ್ಥಳ ಹಂಚಿಕೊಂಡಿದ್ದು 5 ನಿಮಿಷದ ಹಿಂದೆ (3 ನವೀಕರಣಗಳು), ನಿಖರತೆ ಸುಮಾರು 10 m.");
  assert.match(sample("Call +91-80-25591325"), /\+91-80-25591325$/);
  assert.equal(sample("· Dec 25"), sample("· 25 Dec"));
  for (const reason of ["You have been running for 85 s.", "You have been standing still for 4 min.", "You have been moving as fast as a vehicle for 85 s.", "You are 560 m from your route, for 80 s.", "You have been away from your route for 2 min."]) assert.doesNotMatch(sample(reason), /[A-Za-z]{3}/, reason);
});

test("a line made of several parts is translated part by part", () => {
  const line = "Your position: accurate to about 12 m · 40 m from your usual route · nearest police 1.2 km · nearest hospital 800 m";
  const [, replace] = KN_PATTERNS.find(([p]) => p.test(line));
  const out = replace(line);
  assert.doesNotMatch(out, /[A-Za-z]{3,}/);
  for (const distance of ["12 m", "40 m", "1.2 km", "800 m"]) assert.ok(out.includes(distance), distance);
});

test("everything that can go wrong with an account, an invitation or a help request has Kannada", () => {
  const known = (text) => text in KN || KN_PATTERNS.some(([p]) => p.test(text));
  const missing = [];
  for (const file of ["backend.js", "firebase.js", "pages/action.js", "pages/auth.js"]) {
    const code = readFileSync(join(web, "src", file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    for (const [, text] of code.matchAll(/"([A-Z][^"\\\n]*[a-z][.!?])"/g)) if (text.includes(" ") && !known(text)) missing.push(`${file}: ${text}`);
  }
  assert.deepEqual(missing, []);
});

test("the test copy says that its accounts are not the real ones, in both languages", () => {
  const code = readFileSync(join(web, "src/pages/auth.js"), "utf8");
  for (const text of ["This is the test copy on this computer, and it has no account with that email. Create one below, or use your real account:", "Log in to the real VIGILIA"]) {
    assert.ok(code.includes(`"${text}"`), text);
    assert.match(KN[text] ?? "", KANNADA, text);
  }
});

test("the main pages' text has Kannada", () => {
  const pages = ["index", "login", "signup", "setup", "app", "session", "nearby", "contacts", "activity", "settings", "help"];
  const strings = new Set();
  for (const page of pages) {
    const html = readFileSync(join(web, `${page}.html`), "utf8")
      .replace(/<(script|style|svg)[\s\S]*?<\/\1>/g, "")
      .replace(/<title>([^<]*) · VIGILIA<\/title>/g, "<title>$1</title>") // the tab title's own part
      .replace(/<(\w+)\b[^>]*data-(?:street-copy|walk-home)="[^"]+"[^>]*>[^<]*<\/\1>/g, "")
      .replace(/<!--[\s\S]*?-->/g, "");
    for (const m of html.matchAll(/>([^<>]+)</g)) {
      const text = m[1].replace(/\s+/g, " ").trim().replace(/&amp;/g, "&");
      if (/[a-z]{3}/i.test(text) && !/^(VIGILIA|SHREYAS|AUPRC|v\d|English$)/.test(text)) strings.add(text);
    }
  }
  const missing = [...strings].filter((s) => !(s in KN) && !KN_PATTERNS.some(([p]) => p.test(s)));
  assert.ok(missing.length <= 0.03 * strings.size, `${missing.length} of ${strings.size} untranslated:\n${missing.join("\n")}`);
  assert.ok(readdirSync(web).includes("index.html"));
});

test("every sentence about the concern and the decision has Kannada", () => {
  const known = (text) => text in KN || KN_PATTERNS.some(([p]) => p.test(text));
  const spoken = /export function spokenQuestion[\s\S]*?\n}/; // the local voice speaks English
  const code = readFileSync(join(web, "src/ui/journey.js"), "utf8").replace(spoken, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const missing = [...code.matchAll(/"([A-Z][^"\\\n]*[a-z][^"\n]*)"/g)].map((m) => m[1]).filter((text) => !known(text));
  assert.deepEqual(missing, []);
  const rendered = MEASURES.map((m) => m.title + measuresTable(m)).join("") + scriptedTable();
  const told = [...`>${rendered}<`.matchAll(/>([^<>]+)</g)].map((m) => m[1].trim()).filter((x) => /[a-z]{3}/i.test(x));
  assert.deepEqual(told.filter((x) => !known(x)), []);
  for (const made of ["If you don't answer within 60 s and the signs stay, a countdown starts. You can cancel it the whole time.", "Help is offered only if you have not answered after 30 s and the signs are still there.", "The map marks this street as not lit. A street mapped as lit is 120 m away. The map can be out of date.", "Mapped as open 24 hours: a hospital, 300 m away.", "Seen by 2 contacts", "25 s ago", "4 min ago", "3 of 5 answers known. Until then VIGILIA starts from 60 s."]) assert.ok(known(made), made);
});
