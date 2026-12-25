// AI Companion (/companion): the same page from every menu, the local voice server, Guide-to-pet
// state mapping, speaker playback state events, page/CSP structure, reduced motion and Kannada.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { createGuide, petStateFor } from "../src/guide/controller.js";
import { createSpeaker } from "../src/guide/speech.js";
import { KN, KN_PATTERNS } from "../src/i18n-kn.js";
import { companionConversationHref, companionUrlFor } from "../src/ui/companion-config.js";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(web, path), "utf8");

test("every menu opens /companion, on every copy; only that page offers the local voice server", () => {
  const shell = read("src/ui/shell.js");
  const dock = read("src/ui/companion-dock.js");
  const page = read("src/pages/companion.js");
  assert.match(shell, /<a class="companion-nav" href="\/companion" data-companion-nav\$\{companionCurrent\}>/);
  assert.match(dock, /data-dock-link href="\$\{isPublic \? "\/login\?next=%2Fcompanion" : "\/companion"\}"/);
  for (const [name, code] of Object.entries({ shell, dock, landing: read("src/pages/landing.js") })) {
    assert.doesNotMatch(code, /5160|COMPANION_URL/, `${name}: the voice server usually is not running, so no menu may lead to it`);
  }

  // The voice server has its own address and storage, so the pet travels in the link.
  assert.match(page, /if \(COMPANION_URL\)/);
  assert.equal(companionUrlFor("vigilia-skit.vercel.app"), "", "hosted copies have no voice server");
  assert.equal(
    companionConversationHref(companionUrlFor("127.0.0.1"), { pet: "cat", collar: "blue", name: "Milo" }),
    "http://127.0.0.1:5160/conversation?pet=cat&collar=blue&name=Milo",
  );
  for (const text of ["Live voice conversation", "In English, on this computer only. Its server runs when VIGILIA was started with", "Open conversation"]) {
    assert.ok(page.includes(text) && KN[text], text);
  }

  assert.doesNotMatch(shell, /<button[^>]*class="companion-nav"[^>]*disabled/, "AI Companion nav item is never a disabled button");
  assert.match(shell, /page === "companion" \? ' aria-current="page"' : ""/);
});

test("petStateFor maps Guide controller states to idle, listening, thinking and speaking", () => {
  assert.equal(petStateFor(null), "idle");
  assert.equal(petStateFor({ phase: "choose", speaking: false, thinking: false }), "idle");
  assert.equal(petStateFor({ phase: "result", speaking: false, thinking: false }), "idle");
  assert.equal(petStateFor({ phase: "blocked", speaking: false, thinking: false }), "idle");
  assert.equal(petStateFor({ phase: "emergency", speaking: false, thinking: false }), "idle");

  assert.equal(petStateFor({ phase: "listening", speaking: false, thinking: false }), "listening");
  assert.equal(petStateFor({ phase: "listening", speaking: true, thinking: true }), "listening", "listening takes precedence");

  assert.equal(petStateFor({ phase: "result", speaking: true, thinking: false }), "speaking");
  assert.equal(petStateFor({ phase: "choose", speaking: true, thinking: true }), "speaking", "speaking takes precedence over thinking");

  assert.equal(petStateFor({ phase: "choose", speaking: false, thinking: true }), "thinking");
  assert.equal(petStateFor({ phase: "choose", speaking: false, message: "talk.checking" }), "thinking");
  assert.equal(petStateFor({ phase: "choose", speaking: false, voice: "downloading" }), "thinking");
});

test("createSpeaker reports speaking start, end and stop without stale-utterance races", () => {
  const spoken = [];
  const events = [];
  const synth = {
    getVoices: () => [{ lang: "en-IN", localService: true, name: "Local EN" }],
    speak(utterance) {
      spoken.push(utterance);
    },
    cancel() {},
  };
  class Utterance {
    constructor(text) {
      this.text = text;
    }
  }
  const speaker = createSpeaker(
    { speechSynthesis: synth, SpeechSynthesisUtterance: Utterance },
    "en-IN",
    { onSpeaking: (active) => events.push(active) },
  );

  assert.equal(speaker.speaking, false);
  assert.equal(speaker.speak("First prompt."), true);
  assert.equal(speaker.speaking, true);
  assert.deepEqual(events, [true]);

  // Starting a second prompt before the first fires onend: stale onend must not clear speaking.
  assert.equal(speaker.speak("Second prompt."), true);
  spoken[0].onend();
  assert.equal(speaker.speaking, true);
  assert.deepEqual(events, [true]);

  // Ending the current prompt clears speaking back to false.
  spoken[1].onend();
  assert.equal(speaker.speaking, false);
  assert.deepEqual(events, [true, false]);

  // Stopping mid-speech clears speaking immediately.
  assert.equal(speaker.speak("Third prompt."), true);
  assert.equal(speaker.speaking, true);
  speaker.stop();
  assert.equal(speaker.speaking, false);
  assert.deepEqual(events, [true, false, true, false]);
});

test("Guide controller drives pet states through checking, listening, thinking, speaking and idle", async () => {
  let listenerHandlers = null;
  const spoken = [];
  const synth = {
    getVoices: () => [{ lang: "en-IN", localService: true, name: "Local EN" }],
    speak(utterance) {
      spoken.push(utterance);
    },
    cancel() {},
  };
  class Utterance {
    constructor(text) {
      this.text = text;
    }
  }
  const env = { speechSynthesis: synth, SpeechSynthesisUtterance: Utterance };
  const speech = {
    recognitionSupport: async () => "available",
    installLanguage: async () => true,
    createListener: (_env, options) => {
      listenerHandlers = options;
      let active = false;
      return {
        get listening() {
          return active;
        },
        async start() {
          active = true;
          options.onState("checking");
          options.onState("listening");
          return true;
        },
        cancel() {
          if (!active) return;
          active = false;
          options.onState("idle");
        },
      };
    },
    createSpeaker: (e, locale, opts) => createSpeaker(e, locale, opts),
  };

  const petStates = [];
  const g = createGuide({
    env,
    speech,
    mode: "app",
    onChange: (next) => petStates.push(petStateFor(next)),
  });

  assert.equal(petStateFor(g.state), "idle");
  g.setSpeak(true);

  await g.talk();
  assert.ok(petStates.includes("thinking"), "checking microphone enters thinking");
  assert.equal(petStateFor(g.state), "listening");

  listenerHandlers.onState("heard");
  assert.equal(petStateFor(g.state), "thinking");
  listenerHandlers.onResult("open nearby help");
  assert.equal(petStateFor(g.state), "speaking", "read-aloud plays on the matched card");

  spoken.at(-1).onend();
  assert.equal(petStateFor(g.state), "idle", "finishing read-aloud returns pet to idle");

  // Stopping during speech returns immediately to idle.
  g.pick("contacts");
  assert.equal(petStateFor(g.state), "speaking");
  g.stop();
  assert.equal(petStateFor(g.state), "idle");
});

test("companion.html, companion.css, assistant.js and i18n meet page, CSP and accessibility rules", () => {
  const html = read("companion.html");
  assert.match(html, /<script src="\/src\/ui\/transitions\.js"><\/script>/);
  assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest">/);
  assert.match(html, /<link rel="icon" type="image\/svg\+xml" href="\/img\/favicon\.svg">/);
  assert.match(html, /<meta name="theme-color"/);
  assert.match(html, /<!-- modulepreload: written by web\/scripts\/build\.mjs -->/);
  assert.match(html, /<link rel="modulepreload" href="\/src\/ui\/shell\.js">/);
  assert.match(html, /<script type="module" src="\/src\/pages\/companion\.js"><\/script>/);
  assert.match(html, /data-pet-art="scene"/);
  assert.match(html, /data-pet-name/);
  assert.match(html, /href="\/settings#companion"/);
  assert.match(html, /data-guide-entry/);
  assert.match(html, /href="tel:112"/);
  assert.doesNotMatch(html, /\sstyle="/, "no inline styles (CSP style-src 'self')");
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/, "no inline scripts (CSP script-src 'self')");

  const css = read("src/ui/companion.css");
  for (const state of ["idle", "listening", "thinking", "speaking"]) {
    assert.match(css, new RegExp(`data-state="${state}"`), `styles ${state} state`);
  }
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*animation:\s*none\s*!important/);

  const assistant = read("src/ui/assistant.js");
  assert.match(assistant, /const includeAi = page !== "companion";/, "no Gemini chat on /companion");

  // Every visible English string in companion.html has a Kannada entry.
  const stripped = html
    .replace(/<(script|style|svg)[\s\S]*?<\/\1>/g, "")
    .replace(/<title>([^<]*) · VIGILIA<\/title>/g, "<title>$1</title>")
    .replace(/<!--[\s\S]*?-->/g, "");
  for (const m of stripped.matchAll(/>([^<>]+)</g)) {
    const text = m[1].replace(/\s+/g, " ").trim().replace(/&amp;/g, "&");
    if (!/[a-z]{3}/i.test(text) || /^VIGILIA$/.test(text)) continue;
    assert.ok(text in KN || KN_PATTERNS.some(([p]) => p.test(text)), `Missing Kannada for: ${text}`);
  }
});
