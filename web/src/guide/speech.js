/**
 * The Guide's voice, on the device only.
 *
 * Listening: push-to-talk with the Web Speech API, and only when the browser confirms on-device
 * recognition for the locale (`SpeechRecognition.available({ langs, processLocally: true })` answers
 * "available") and the recognizer supports `processLocally`. Anything else means no listening: the
 * Guide never falls back to the browser's cloud recognition, and a language pack is installed only
 * when the person taps Install (`installLanguage`). One phrase per tap, with a time limit.
 *
 * Speaking: `speechSynthesis` with a voice the browser runs locally (`localService`) for the locale;
 * without one, only the recorded English prompts. The caller decides when to speak. While it speaks,
 * `onMouth` gets the shapes of the lips (companion/visemes.js), kept in step with the voice.
 *
 * `env` is the window (or a test double). Nothing here stores, sends or logs what was heard.
 */

import { createClipMouth, createMouth } from "../companion/visemes.js";
import { FPS, LOUDNESS } from "./clip-loudness.js";
import { clipFor, CLIPS } from "./spoken-clips.js";

const LOCALES = Object.freeze({ en: "en-IN", kn: "kn-IN" });
export const localeFor = (lang) => LOCALES[lang] ?? LOCALES.en;

const Recognition = (env) => env?.SpeechRecognition ?? env?.webkitSpeechRecognition ?? null;
const KNOWN = new Set(["available", "downloadable", "downloading", "unavailable"]);

/**
 * Whether on-device recognition is ready for `locale`: "available", "downloadable", "downloading",
 * "unavailable" or "unsupported" (no on-device recognition in this browser at all).
 */
export async function recognitionSupport(env, locale) {
  const SR = Recognition(env);
  if (!SR || typeof SR.available !== "function" || !("processLocally" in SR.prototype)) return "unsupported";
  try {
    const answer = await SR.available({ langs: [locale], processLocally: true });
    return KNOWN.has(answer) ? answer : "unavailable";
  } catch {
    return "unavailable";
  }
}

/** Ask the browser to download the on-device language pack. Call only from the person's tap. */
export async function installLanguage(env, locale) {
  const SR = Recognition(env);
  if (!SR || typeof SR.install !== "function") return false;
  try {
    return Boolean(await SR.install({ langs: [locale], processLocally: true }));
  } catch {
    return false;
  }
}

const ERRORS = { "not-allowed": "denied", "service-not-allowed": "denied", "no-speech": "nomatch", aborted: "nomatch", "audio-capture": "denied" };

/**
 * One push-to-talk listener. `onState(name, detail)` gets "checking", "listening", "heard",
 * "nomatch", "denied", "unavailable" and then "idle". The exception is "unavailable" from a
 * check that never started listening: it is the last state, so the controller shows it as final.
 * `onResult(text)` gets the phrase once.
 *
 * Each attempt has a token. `finish` and every browser callback ignore a token that is no longer
 * `live`, so a check answered after cancel, or after a quick restart, starts nothing and reports nothing.
 */
export function createListener(env, { locale, onState, onResult, timeoutMs = 8000 }) {
  const later = env?.setTimeout ?? globalThis.setTimeout;
  const clear = env?.clearTimeout ?? globalThis.clearTimeout;
  let live = 0; // token of the attempt in progress; 0 when idle
  let attempts = 0;
  let rec = null;
  let timer = null;

  function finish(token, state, detail, { idle = true } = {}) {
    if (!token || token !== live) return;
    live = 0;
    if (timer) clear(timer);
    timer = null;
    if (rec) {
      rec.onresult = rec.onerror = rec.onend = null;
      const old = rec;
      rec = null;
      try {
        old.abort();
      } catch {
        /* already stopped */
      }
    }
    if (state) onState(state, detail);
    if (idle) onState("idle");
  }

  return {
    get listening() {
      return live !== 0;
    },
    async start() {
      if (live) return false;
      const token = ++attempts;
      live = token;
      let heard = false;
      onState("checking");
      const support = await recognitionSupport(env, locale);
      if (token !== live) return false; // cancelled or restarted while checking
      if (support !== "available") {
        live = 0;
        onState("unavailable", support);
        return false;
      }
      const SR = Recognition(env);
      rec = new SR();
      rec.lang = locale;
      rec.processLocally = true;
      if (rec.processLocally !== true) {
        rec = null;
        live = 0;
        onState("unavailable", "unsupported");
        return false;
      }
      rec.interimResults = false;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      rec.onresult = (event) => {
        const text = event?.results?.[0]?.[0]?.transcript ?? "";
        if (token !== live || heard || !text.trim()) return;
        heard = true;
        onState("heard");
        onResult(text);
      };
      // An error ends the attempt here, so the "end" that follows it cannot turn "denied" into "nomatch".
      rec.onerror = (event) => finish(token, ERRORS[event?.error] ?? "unavailable", event?.error);
      rec.onend = () => finish(token, heard ? null : "nomatch");
      try {
        rec.start();
      } catch {
        finish(token, "unavailable");
        return false;
      }
      if (token !== live) return false; // ended synchronously by an error
      timer = later(() => finish(token, "nomatch"), timeoutMs);
      onState("listening");
      return true;
    },
    /** Stop listening now; nothing heard after this is reported. */
    cancel() {
      finish(live, null);
    },
  };
}

const norm = (lang) => String(lang ?? "").replace("_", "-").toLowerCase();

/** A local voice for `locale`: the exact locale first, then the same language. */
function pickVoice(env, locale) {
  const voices = (env?.speechSynthesis?.getVoices?.() ?? []).filter((v) => v.localService === true);
  const want = norm(locale);
  return voices.find((v) => norm(v.lang) === want) ?? voices.find((v) => norm(v.lang).split("-")[0] === want.split("-")[0]) ?? null;
}

const RATE = 0.92; // a little slower than default: clearer for new listeners
/** The loudness of a recorded clip, from its address. */
const loudnessOf = (url) => ({ fps: FPS, levels: [...(LOUDNESS[url.match(/([^/]+)\.mp3$/)?.[1]] ?? "")].map((digit) => parseInt(digit, 16) / 15) });

/** Speaks short prompts in `locale` with a local voice, or not at all. */
export function createSpeaker(env, locale, { onSpeaking, onMouth } = {}) {
  const synth = env?.speechSynthesis;
  const lang = locale.split("-")[0];
  const Utterance = env?.SpeechSynthesisUtterance;
  let clip = null;
  let speaking = false;
  let token = 0;
  const canUseClips = locale === "en-IN" && Boolean(env?.Audio) && CLIPS.size > 0;
  function setSpeaking(next) {
    const active = Boolean(next);
    if (active === speaking) return;
    speaking = active;
    if (!active) onMouth?.(null);
    onSpeaking?.(active);
  }
  function stopClip() {
    if (!clip) return;
    clip.onended = clip.onerror = clip.onpause = null;
    clip.pause();
  }
  return {
    get speaking() {
      return speaking;
    },
    /** Whether there is a voice; with a text, whether that text can be said (a few prompts are recorded). */
    canSpeak: (text) => Boolean(synth && Utterance && pickVoice(env, locale)) || (canUseClips && (!text || Boolean(clipFor(text)))),
    speak(text) {
      const voice = synth && Utterance ? pickVoice(env, locale) : null;
      const my = ++token;
      stopClip();
      if (!text) {
        setSpeaking(false);
        return false;
      }
      if (!voice) {
        const url = canUseClips && clipFor(text);
        if (!url) {
          setSpeaking(false);
          return false;
        }
        try {
          clip ??= new env.Audio();
          clip.onended = clip.onerror = clip.onpause = () => {
            if (token === my) setSpeaking(false);
          };
          clip.src = url;
          onMouth?.(createClipMouth(text, { lang, loudness: loudnessOf(url), time: () => clip.currentTime }));
          setSpeaking(true);
          const playing = clip.play();
          playing?.catch?.(() => {
            if (token === my) setSpeaking(false);
          });
          return true;
        } catch {
          if (token === my) setSpeaking(false);
          return false;
        }
      }
      synth.cancel();
      const utterance = new Utterance(text);
      utterance.voice = voice;
      utterance.lang = locale;
      utterance.rate = RATE;
      const lips = onMouth ? createMouth(text, { lang, rate: RATE }) : null;
      utterance.onstart = () => {
        if (token !== my) return;
        lips?.start();
        setSpeaking(true);
      };
      utterance.onboundary = (event) => {
        if (token === my && (event?.name ?? "word") === "word") lips?.word(event.charIndex);
      };
      utterance.onend = utterance.onerror = () => {
        if (token === my) setSpeaking(false);
      };
      if (lips) onMouth(lips);
      setSpeaking(true);
      synth.speak(utterance);
      return true;
    },
    stop() {
      token += 1;
      stopClip();
      setSpeaking(false);
      try {
        synth?.cancel();
      } catch {
        /* nothing to stop */
      }
    },
  };
}
