// The Guide's speech (web/src/guide/speech.js), with a mocked SpeechRecognition and
// speechSynthesis: recognition runs only on the device (processLocally) for a locale the browser
// confirms is available, never falls back to cloud recognition, installs a language pack only when
// asked, and listening and speaking stop on cancel.

import { test } from "node:test";
import assert from "node:assert/strict";

import { createListener, createSpeaker, installLanguage, localeFor, recognitionSupport } from "../src/guide/speech.js";

/** A fake browser. `availability` is what SpeechRecognition.available() answers. */
function fakeEnv({ availability = "available", hasAvailable = true, localProperty = true, voices = [] } = {}) {
  const made = [];
  const calls = { available: [], install: [] };
  class SR {
    constructor() {
      this.started = false;
      this.aborted = false;
      made.push(this);
    }
    start() {
      this.started = true;
    }
    abort() {
      this.aborted = true;
      this.onend?.();
    }
    stop() {
      this.onend?.();
    }
  }
  if (localProperty) {
    Object.defineProperty(SR.prototype, "processLocally", {
      get() {
        return this._local ?? false;
      },
      set(value) {
        this._local = Boolean(value);
      },
      configurable: true,
    });
  }
  if (hasAvailable) {
    SR.available = async (options) => {
      calls.available.push(options);
      return availability;
    };
    SR.install = async (options) => {
      calls.install.push(options);
      return true;
    };
  }
  const timers = [];
  const synth = {
    spoken: [],
    cancelled: 0,
    getVoices: () => voices,
    speak(utterance) {
      this.spoken.push(utterance);
    },
    cancel() {
      this.cancelled += 1;
    },
  };
  class Utterance {
    constructor(text) {
      this.text = text;
    }
  }
  const env = {
    SpeechRecognition: SR,
    speechSynthesis: synth,
    SpeechSynthesisUtterance: Utterance,
    setTimeout: (fn, ms) => {
      timers.push({ fn, ms });
      return timers.length;
    },
    clearTimeout: (id) => {
      if (timers[id - 1]) timers[id - 1].fn = null;
    },
  };
  return { env, made, calls, synth, timers, SR };
}

const said = (rec, transcript) => rec.onresult?.({ results: [[{ transcript, confidence: 0.9 }]] });

test("locales are English (India) and Kannada (India)", () => {
  assert.equal(localeFor("en"), "en-IN");
  assert.equal(localeFor("kn"), "kn-IN");
  assert.equal(localeFor("fr"), "en-IN");
});

test("no recognition, no available() or no processLocally means unsupported", async () => {
  assert.equal(await recognitionSupport({}, "en-IN"), "unsupported");
  assert.equal(await recognitionSupport(fakeEnv({ hasAvailable: false }).env, "en-IN"), "unsupported");
  assert.equal(await recognitionSupport(fakeEnv({ localProperty: false }).env, "en-IN"), "unsupported");
});

test("availability is asked for on-device recognition in the chosen locale", async () => {
  const { env, calls } = fakeEnv({ availability: "downloadable" });
  assert.equal(await recognitionSupport(env, "kn-IN"), "downloadable");
  assert.deepEqual(calls.available, [{ langs: ["kn-IN"], processLocally: true }]);
  const broken = fakeEnv();
  broken.env.SpeechRecognition.available = async () => {
    throw new Error("nope");
  };
  assert.equal(await recognitionSupport(broken.env, "en-IN"), "unavailable");
  assert.equal(await recognitionSupport(fakeEnv({ availability: "something-new" }).env, "en-IN"), "unavailable");
});

test("listening starts only when on-device recognition is available, with processLocally on", async () => {
  const { env, made } = fakeEnv();
  const states = [];
  const heard = [];
  const listener = createListener(env, { locale: "en-IN", onState: (s) => states.push(s), onResult: (t) => heard.push(t) });
  assert.equal(await listener.start(), true);
  assert.equal(made.length, 1);
  const rec = made[0];
  assert.equal(rec.lang, "en-IN");
  assert.equal(rec.processLocally, true);
  assert.equal(rec.interimResults, false);
  assert.equal(rec.continuous, false);
  assert.equal(rec.started, true);
  said(rec, "open contacts");
  rec.onend?.();
  assert.deepEqual(heard, ["open contacts"]);
  assert.deepEqual(states, ["checking", "listening", "heard", "idle"]);
});

test("never falls back to cloud recognition when the locale is not on the device", async () => {
  for (const availability of ["downloadable", "downloading", "unavailable"]) {
    const { env, made, calls } = fakeEnv({ availability });
    const states = [];
    const listener = createListener(env, { locale: "kn-IN", onState: (s, detail) => states.push([s, detail]), onResult: () => {} });
    assert.equal(await listener.start(), false, availability);
    assert.equal(made.length, 0, `${availability}: no recognizer is created`);
    assert.equal(calls.install.length, 0, `${availability}: nothing is installed without a tap`);
    assert.deepEqual(states, [["checking", undefined], ["unavailable", availability]], availability);
  }
  const { env, made } = fakeEnv({ localProperty: false });
  const states = [];
  assert.equal(await createListener(env, { locale: "en-IN", onState: (s, d) => states.push([s, d]), onResult() {} }).start(), false);
  assert.equal(made.length, 0);
  assert.deepEqual(states.at(-1), ["unavailable", "unsupported"]);
});

test("a refused start leaves the listener ready for the next tap", async () => {
  const { env, made } = fakeEnv({ availability: "downloadable" });
  const listener = createListener(env, { locale: "kn-IN", onState() {}, onResult() {} });
  assert.equal(await listener.start(), false);
  assert.equal(listener.listening, false);
  env.SpeechRecognition.available = async () => "available";
  assert.equal(await listener.start(), true);
  assert.equal(made.length, 1);
  assert.equal(listener.listening, true);
});

test("a check answered after cancel or a quick restart starts no stale recognizer", async () => {
  const { env, made, calls } = fakeEnv();
  const answers = [];
  env.SpeechRecognition.available = (options) => {
    calls.available.push(options);
    return new Promise((resolve) => answers.push(resolve));
  };
  const states = [];
  const heard = [];
  const listener = createListener(env, { locale: "kn-IN", onState: (s, d) => states.push([s, d]), onResult: (t) => heard.push(t) });

  const first = listener.start();
  listener.cancel();
  const second = listener.start();
  answers[1]("available");
  assert.equal(await second, true);
  answers[0]("available"); // the cancelled check answers late
  assert.equal(await first, false);

  assert.equal(made.length, 1, "only the restarted attempt has a recognizer");
  assert.equal(made[0].lang, "kn-IN");
  assert.equal(made[0].started, true);
  assert.deepEqual(states, [["checking", undefined], ["idle", undefined], ["checking", undefined], ["listening", undefined]]);
  said(made[0], "open maps");
  made[0].onend?.();
  assert.deepEqual(heard, ["open maps"]);
});

test("a language pack is installed only through installLanguage", async () => {
  const { env, calls } = fakeEnv({ availability: "downloadable" });
  assert.equal(await installLanguage(env, "kn-IN"), true);
  assert.deepEqual(calls.install, [{ langs: ["kn-IN"], processLocally: true }]);
  assert.equal(await installLanguage({}, "kn-IN"), false);
});

test("cancel aborts listening and no late result is reported", async () => {
  const { env, made } = fakeEnv();
  const heard = [];
  const states = [];
  const listener = createListener(env, { locale: "en-IN", onState: (s) => states.push(s), onResult: (t) => heard.push(t) });
  await listener.start();
  listener.cancel();
  assert.equal(made[0].aborted, true);
  said(made[0], "go home");
  assert.deepEqual(heard, []);
  assert.equal(states.at(-1), "idle");
  assert.equal(listener.listening, false);
});

test("listening stops by itself after the time limit", async () => {
  const { env, made, timers } = fakeEnv();
  const states = [];
  const listener = createListener(env, { locale: "en-IN", onState: (s) => states.push(s), onResult() {}, timeoutMs: 8000 });
  await listener.start();
  assert.equal(timers.at(-1).ms, 8000);
  timers.at(-1).fn();
  assert.equal(made[0].aborted, true);
  assert.ok(states.includes("nomatch"));
});

test("errors end listening with a plain state", async () => {
  for (const [error, state] of [["not-allowed", "denied"], ["no-speech", "nomatch"], ["language-not-supported", "unavailable"], ["network", "unavailable"]]) {
    const { env, made } = fakeEnv();
    const states = [];
    const listener = createListener(env, { locale: "en-IN", onState: (s) => states.push(s), onResult() {} });
    await listener.start();
    made[0].onerror?.({ error });
    made[0].onend?.();
    assert.deepEqual(states, ["checking", "listening", state, "idle"], `${error}`);
  }
});

test("a second start while listening does nothing", async () => {
  const { env, made } = fakeEnv();
  const listener = createListener(env, { locale: "en-IN", onState() {}, onResult() {} });
  await listener.start();
  assert.equal(await listener.start(), false);
  assert.equal(made.length, 1);
});

test("speech uses only a local voice for the locale, and stops on request", () => {
  const voices = [
    { lang: "kn-IN", localService: false, name: "Cloud Kannada" },
    { lang: "en-IN", localService: true, name: "Local English India" },
    { lang: "en-GB", localService: true, name: "Local English UK" },
  ];
  const { env, synth } = fakeEnv({ voices });
  const english = createSpeaker(env, "en-IN");
  assert.equal(english.canSpeak(), true);
  assert.equal(english.speak("Tap a picture."), true);
  assert.equal(synth.spoken.length, 1);
  assert.equal(synth.spoken[0].voice.name, "Local English India");
  assert.equal(synth.spoken[0].lang, "en-IN");
  english.stop();
  assert.ok(synth.cancelled >= 1);

  const kannada = createSpeaker(env, "kn-IN");
  assert.equal(kannada.canSpeak(), false, "a cloud-only Kannada voice is not used");
  assert.equal(kannada.speak("ಚಿತ್ರವನ್ನು ಒತ್ತಿ"), false);
  assert.equal(synth.spoken.length, 1);

  assert.equal(createSpeaker({}, "en-IN").canSpeak(), false);
});

test("speaking again first stops what was being said", () => {
  const { env, synth } = fakeEnv({ voices: [{ lang: "en-IN", localService: true, name: "A" }] });
  const speaker = createSpeaker(env, "en-IN");
  speaker.speak("one");
  const before = synth.cancelled;
  speaker.speak("two");
  assert.equal(synth.cancelled, before + 1);
});
