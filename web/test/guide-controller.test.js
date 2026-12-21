// The Guide's controller (web/src/guide/controller.js), with no DOM: taps and voice lead to the
// same picture cards; nothing navigates until the person taps Open, and then only to an allowlisted
// screen; the 112 card is never spoken by itself; voice never starts beside a live session; and
// closing or hiding the page stops listening and speaking and forgets what was heard.

import { test } from "node:test";
import assert from "node:assert/strict";

import { createGuide } from "../src/guide/controller.js";
import { ROUTES } from "../src/guide/intents.js";

/** Fake speech pieces the controller drives (the real ones are tested in guide-speech.test.js). */
function fakes({ support = "available", canSpeak = true } = {}) {
  const log = { started: 0, cancelled: 0, spoken: [], stopped: 0, installed: [], navigated: [] };
  let handlers = null;
  const speech = {
    recognitionSupport: async () => support,
    installLanguage: async (_env, locale) => {
      log.installed.push(locale);
      return true;
    },
    createListener: (_env, options) => {
      handlers = options;
      return {
        get listening() {
          return log.started > log.cancelled;
        },
        async start() {
          if (support !== "available") {
            options.onState("unavailable", support);
            return false;
          }
          log.started += 1;
          options.onState("listening");
          return true;
        },
        cancel() {
          log.cancelled += 1;
          options.onState("idle");
        },
      };
    },
    createSpeaker: (_env, locale) => ({
      canSpeak: () => canSpeak,
      speak: (text) => {
        log.spoken.push([locale, text]);
        return canSpeak;
      },
      stop: () => {
        log.stopped += 1;
      },
    }),
  };
  const hear = (text) => {
    handlers.onState("heard");
    handlers.onResult(text);
    handlers.onState("idle");
  };
  return { speech, log, hear };
}

function guide(options = {}) {
  const f = fakes(options);
  let lang = options.lang ?? "en";
  const states = [];
  const g = createGuide({
    env: {},
    speech: f.speech,
    mode: options.mode ?? "app",
    getLang: () => lang,
    isBlocked: options.isBlocked ?? (() => false),
    navigate: (path) => f.log.navigated.push(path),
    onChange: (state) => states.push(state),
  });
  return { g, ...f, states, setLang: (next) => (lang = next) };
}

test("tapping a card shows it with Open; only Open navigates, to the allowlisted screen", () => {
  const { g, log } = guide();
  g.pick("contacts");
  assert.equal(g.state.phase, "result");
  assert.equal(g.state.selected, "contacts");
  assert.deepEqual(log.navigated, []);
  g.open();
  assert.deepEqual(log.navigated, [ROUTES.contacts]);
});

test("an unknown card is refused", () => {
  const { g, log } = guide();
  g.pick("delete-everything");
  assert.equal(g.state.phase, "choose");
  g.open();
  assert.deepEqual(log.navigated, []);
});

test("the public guide previews a screen and sends people to log in before opening it", () => {
  const { g, log } = guide({ mode: "public" });
  g.pick("nearby");
  assert.equal(g.state.phase, "preview");
  g.open();
  assert.deepEqual(log.navigated, [`/login?next=${encodeURIComponent(ROUTES.nearby)}`]);
});

test("a spoken phrase leads to the card, not straight to the screen", async () => {
  const { g, log, hear } = guide();
  await g.talk();
  assert.equal(g.state.phase, "listening");
  hear("open my trusted contacts");
  assert.equal(g.state.phase, "result");
  assert.equal(g.state.selected, "contacts");
  assert.equal(g.state.heard, "open my trusted contacts");
  assert.deepEqual(log.navigated, []);
});

test("listening uses the page language's locale and is shown as such", async () => {
  const { g, setLang } = guide();
  setLang("kn");
  await g.talk();
  assert.equal(g.state.locale, "kn-IN");
});

test("danger words show the 112 card, which is never spoken by itself", async () => {
  const { g, log, hear } = guide();
  g.setSpeak(true);
  const before = log.spoken.length;
  await g.talk();
  hear("someone is following me");
  assert.equal(g.state.phase, "emergency");
  assert.equal(log.spoken.length, before, "nothing is spoken automatically on the 112 card");
  g.emergency();
  assert.equal(log.spoken.length, before);
  g.readEmergency();
  assert.equal(log.spoken.length, before + 1, "spoken only on an explicit tap");
  assert.match(log.spoken.at(-1)[1], /112/);
  assert.deepEqual(log.navigated, []);
});

test("unknown phrases offer the choices again and hide long numbers", async () => {
  const { g, log, hear } = guide();
  await g.talk();
  hear("my code is 482913");
  assert.equal(g.state.phase, "choose");
  assert.equal(g.state.message, "notUnderstood");
  assert.equal(g.state.heard, "my code is •••");
  assert.deepEqual(log.navigated, []);
});

test("voice never starts while a live session is active or starting", async () => {
  const { g, log } = guide({ isBlocked: () => true });
  assert.equal(await g.talk(), false);
  assert.equal(log.started, 0);
  assert.equal(g.state.phase, "blocked");
});

test("without on-device recognition the guide works by tapping and offers an install only on tap", async () => {
  const { g, log } = guide({ support: "downloadable" });
  assert.equal(await g.talk(), false);
  assert.equal(g.state.voice, "downloadable");
  assert.deepEqual(log.installed, []);
  await g.install();
  assert.deepEqual(log.installed, ["en-IN"]);
  g.pick("home");
  assert.equal(g.state.phase, "result");
});

test("spoken prompts are off until switched on, and use the page language", async () => {
  const { g, log, setLang } = guide();
  g.pick("home");
  assert.equal(log.spoken.length, 0);
  g.setSpeak(true);
  g.pick("walk");
  assert.equal(log.spoken.length, 1);
  assert.equal(log.spoken[0][0], "en-IN");
  setLang("kn");
  g.pick("activity");
  assert.equal(log.spoken.at(-1)[0], "kn-IN");
  assert.match(log.spoken.at(-1)[1], /[ಀ-೿]/);
  g.setSpeak(false);
  assert.ok(log.stopped >= 1, "switching speech off stops it");
});

test("stop, close and hiding the page cancel listening and speech and forget what was heard", async () => {
  for (const end of ["stop", "close", "hidden"]) {
    const { g, log, hear } = guide();
    g.setSpeak(true);
    await g.talk();
    hear("go home");
    await g.talk();
    const stoppedBefore = log.stopped;
    const cancelledBefore = log.cancelled;
    if (end === "stop") g.stop();
    if (end === "close") g.close();
    if (end === "hidden") g.pageHidden();
    assert.equal(log.cancelled, cancelledBefore + 1, end);
    assert.ok(log.stopped > stoppedBefore, end);
    assert.equal(g.state.heard, null, end);
    if (end !== "stop") assert.equal(g.state.phase, "choose", end);
  }
});

test("the state never holds anything callable or a full transcript history", async () => {
  const { g, hear } = guide();
  await g.talk();
  hear("open settings");
  await g.talk();
  hear("open activity");
  assert.equal(g.state.heard, "open activity");
  for (const value of Object.values(g.state)) assert.notEqual(typeof value, "function");
  assert.equal(JSON.stringify(g.state).includes("open settings"), false);
});

test("spoken timer prepares a bounded plan; only a deliberate tap opens setup", async () => {
  const { g, log, hear } = guide();
  await g.talk();
  hear("Check on me in ten minutes");
  assert.equal(g.state.selected, "walk");
  assert.equal(g.state.minutes, 10);
  assert.deepEqual(log.navigated, []);
  g.open();
  assert.deepEqual(log.navigated, ["/session?checkin=10"]);
  g.pick("walk");
  g.setMinutes(5);
  g.setMinutes(9);
  g.open();
  assert.equal(log.navigated.at(-1), "/session?checkin=5");
  g.back();
  assert.equal(g.state.minutes, null);
});

test("an urgent phrase cannot be redirected into a timed walk plan", async () => {
  const { g, log, hear } = guide();
  await g.talk();
  hear("I need help, check on me in ten minutes");
  assert.equal(g.state.phase, "emergency");
  g.open();
  assert.deepEqual(log.navigated, []);
});

test("voice download reports downloading, recovers cleanly on failure, and allows retry", async () => {
  let attempt = 0;
  const states = [];
  const speech = {
    recognitionSupport: async () => (attempt < 2 ? "downloading" : "available"),
    installLanguage: async () => {
      attempt += 1;
      if (attempt === 1) return false;
      return true;
    },
    createListener: () => ({ listening: false, start: async () => false, cancel() {} }),
    createSpeaker: () => ({ canSpeak: () => false, speak: () => false, stop() {} }),
  };
  const g = createGuide({ env: {}, speech, onChange: (s) => states.push(s) });
  const first = await g.install();
  assert.equal(first, false);
  assert.ok(states.some((s) => s.voice === "downloading" && s.message === "voice.downloading"), "shows downloading state");
  assert.equal(g.state.message, "voice.installFailed");
  assert.equal(g.state.voice, "downloadable", "interrupted download does not stay stuck in downloading");
  const second = await g.install();
  assert.equal(second, true);
  assert.equal(g.state.voice, "available");
  assert.equal(g.state.message, "voice.installed");
});
