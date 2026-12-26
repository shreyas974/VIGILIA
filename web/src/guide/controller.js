/**
 * The Guide's state, without the DOM (panel.js draws it). Taps and voice lead to the same picture
 * cards; a card opens its screen only when the person taps Open, and only an allowlisted one. The
 * 112 card is never read aloud by itself. Voice never starts while a live session is running or
 * starting (`isBlocked`), and stop, close or hiding the page end listening and speaking and forget
 * what was heard. Only the last phrase is kept, shortened and with long numbers hidden.
 */

import { CARDS, ROUTES, isAllowedRoute, redactTranscript, routeIntent, WALK_MINUTES } from "./intents.js";
import * as realSpeech from "./speech.js";
import { localeFor } from "./speech.js";
import { say } from "./strings.js";

/** A state message as a strings.js key: "voice.denied" stays, "choose" is "message.choose". */
export const messageKey = (message) => (message.includes(".") ? message : `message.${message}`);

import { voiceAction } from "./voice-actions.js";

/** Map a Guide controller state to the companion pet's visual state. */
export function petStateFor(state) {
  if (!state) return "idle";
  if (state.phase === "listening") return "listening";
  if (state.speaking) return "speaking";
  if (state.thinking || state.message === "talk.checking" || state.voice === "downloading") return "thinking";
  return "idle";
}

const initial = (mode) => ({
  mode,
  phase: "choose", // choose | listening | result | preview | emergency | blocked
  selected: null,
  heard: null,
  minutes: null,
  note: null,
  message: null,
  choices: [...CARDS],
  voice: null, // last on-device recognition answer: available, downloadable, downloading, unavailable, unsupported, denied, nomatch
  locale: null,
  speakOn: false,
  speaking: false,
  thinking: false,
});

/**
 * `mode` is "app" (signed in) or "public" (the landing page). `navigate(path)` is called only from
 * open(). `onChange(state)` gets a copy after every change. `speech` defaults to ./speech.js.
 */
export function createGuide({ env = globalThis, speech = realSpeech, mode = "app", getLang = () => "en", isBlocked = () => false, navigate, onCommand = () => false, onChange = () => {} }) {
  let state = initial(mode);
  let listener = null;
  let pending = null;
  const speakers = new Map();

  const locale = () => localeFor(getLang());
  const speaker = () => {
    const at = locale();
    if (!speakers.has(at)) {
      speakers.set(at, speech.createSpeaker(env, at, {
        onSpeaking: (active) => {
          if (state.speaking !== active) set({ speaking: active });
        },
      }));
    }
    return speakers.get(at);
  };
  const set = (changes) => {
    state = { ...state, ...changes };
    onChange({ ...state, choices: [...state.choices] });
  };
  /** Say a prompt aloud, only when the person switched reading aloud on and nothing is listening. */
  const prompt = (key) => {
    if (!isBlocked() && state.speakOn && state.phase !== "listening") speaker().speak(say(getLang(), key));
  };
  const cancelListening = () => {
    const active = listener;
    listener = null;
    if (active?.listening) active.cancel();
  };

  function show(intent, { note = null, minutes = null } = {}) {
    if (!CARDS.includes(intent)) {
      set({ phase: "choose", thinking: false, selected: null, note: null, minutes: null, message: null, choices: [...CARDS] });
      return;
    }
    pending = { intent, note, minutes, at: Date.now() };
    set({ phase: mode === "public" ? "preview" : "result", thinking: false, selected: intent, note, minutes, message: null });
    prompt(`say.${intent}`);
  }

  function understood(text) {
    const cmd = voiceAction(text);
    if (cmd === "open" && pending && Date.now()-pending.at <= 25000) {
      const planned = pending;
      pending = null;
      openRoute(planned.intent, planned.minutes);
      return;
    }
    const resultOverride = cmd && onCommand(cmd);
    if (resultOverride) {
      pending = null;
      cancelListening();
      const message = typeof resultOverride === "string" ? resultOverride : "message.done";
      set({ phase:"choose", thinking: false, message, heard:null, selected:null, note:null, minutes:null });
      prompt(messageKey(message));
      return;
    }
    pending = null;
    const heard = redactTranscript(text);
    const result = routeIntent(text);
    if (result.kind === "emergency") set({ phase: "emergency", thinking: false, selected: null, heard, note: result.note ?? null, message: null });
    else if (result.kind === "go") {
      set({ heard, thinking: false });
      show(result.intent, { note: result.note ?? null, minutes: result.minutes });
    } else {
      const choices = result.choices ?? [...CARDS]; // answers and pointing are not shown yet: the six pictures, as before
      const message = result.kind === "empty" ? "voice.nomatch" : choices.length < CARDS.length ? "choose" : "notUnderstood";
      set({ phase: "choose", thinking: false, selected: null, heard, note: null, message, choices });
      prompt(messageKey(message));
    }
  }

  function onState(name, detail) {
    if (name === "idle") listener = null;
    if (name === "checking") set({ thinking: true, message: "talk.checking" });
    else if (name === "heard") set({ phase: state.phase === "listening" ? "choose" : state.phase, thinking: true });
    else if (name === "listening") set({ phase: "listening", thinking: false, message: null });
    else if (name === "unavailable") set({ thinking: false, voice: detail ?? "unavailable", message: `voice.${detail === "unsupported" ? "unsupported" : detail ?? "unavailable"}` });
    else if (name === "denied" || name === "nomatch") set({ thinking: false, voice: name, message: `voice.${name}` });
    else if (name === "idle" && (state.phase === "listening" || state.thinking)) set({ phase: state.phase === "listening" ? "choose" : state.phase, thinking: false });
  }

  function openRoute(intent, minutes) {
    const route = ROUTES[intent];
    if (!isAllowedRoute(route)) return;
    pending = null;
    cancelListening();
    speaker().stop();
    const destination = intent === "walk" && WALK_MINUTES.includes(minutes) ? `${route}?checkin=${minutes}` : route;
    navigate?.(mode === "public" ? `/login?next=${encodeURIComponent(destination)}` : destination);
  }

  return {
    get state() {
      return { ...state, choices: [...state.choices] };
    },
    /** A picture card was tapped (or a phrase named it). */
    pick(intent) {
      cancelListening(); // a tap while listening ends the listening
      show(intent);
    },
    setMinutes(minutes) {
      if (state.selected === "walk" && ["preview", "result"].includes(state.phase) && WALK_MINUTES.includes(minutes)) {
        const selected = state.minutes === minutes ? null : minutes;
        pending = { intent:"walk", minutes:selected, at:Date.now() };
        set({ minutes:selected });
      }
    },
    /** Open the shown card's screen: the only way the Guide navigates. */
    open() {
      if (!["result", "preview"].includes(state.phase)) return;
      openRoute(state.selected, state.minutes);
    },
    /** Show the 112 card (never spoken by itself). */
    emergency() {
      pending = null;
      cancelListening();
      set({ phase: "emergency", thinking: false, selected: null, message: null });
    },
    /** Read the 112 card aloud: only on the person's tap. */
    readEmergency: () => !isBlocked() && speaker().speak(say(getLang(), "emergency.read")),
    readIntro: () => prompt("guide.intro"),
    back: () => { pending=null; set({ phase: "choose", thinking: false, selected: null, note: null, minutes: null, message: null, choices: [...CARDS] }); },
    /** Push to talk. False when voice cannot start (the pictures still work). */
    async talk() {
      if (state.phase === "listening") return false;
      if (isBlocked()) {
        set({ phase: "blocked", thinking: false, message: null });
        return false;
      }
      speaker().stop(); // never listen to our own voice
      cancelListening();
      set({ locale: locale(), heard: null, note: null, message: null, speaking: false, thinking: false });
      // Events from a listener that was cancelled or replaced are ignored.
      const own = speech.createListener(env, {
        locale: locale(),
        onState: (name, detail) => {
          if (listener === own) onState(name, detail);
        },
        onResult: (text) => {
          if (listener === own) { cancelListening(); understood(text); }
        },
      });
      listener = own;
      const started = await own.start();
      if (started) set({ voice: "available" });
      return started;
    },
    /** Download the on-device language pack: only from the person's tap. */
    async install() {
      if (state.voice === "downloading") return false;
      const at = locale();
      set({ locale: at, voice: "downloading", message: "voice.downloading" });
      let ok = false;
      try {
        ok = await speech.installLanguage(env, at);
      } catch {
        ok = false;
      }
      let voice = "unavailable";
      try {
        voice = await speech.recognitionSupport(env, at);
      } catch {
        voice = "unavailable";
      }
      const nextVoice = !ok && voice === "downloading" ? "downloadable" : voice;
      set({
        locale: at,
        voice: nextVoice,
        message: ok && nextVoice === "available" ? "voice.installed" : ok ? `voice.${nextVoice}` : "voice.installFailed",
      });
      return ok;
    },
    /** Check, without listening, whether on-device voice is ready for the current language. */
    async checkVoice() {
      const at = locale();
      const voice = await speech.recognitionSupport(env, at);
      set({ locale: at, voice });
      return voice;
    },
    setSpeak(on) {
      if (!on) speaker().stop();
      set({ speakOn: Boolean(on), ...(!on ? { speaking: false } : {}) });
    },
    canSpeak: () => speaker().canSpeak(),
    /** Stop listening and speaking now, and forget what was heard. */
    stop() {
      pending = null;
      cancelListening();
      for (const s of speakers.values()) s.stop();
      speaker().stop();
      set({ heard: null, thinking: false, speaking: false, phase: state.phase === "listening" ? "choose" : state.phase });
    },
    /** The panel closed: stop everything and start again from the pictures. */
    close() {
      this.stop();
      set({ ...initial(mode), speakOn: state.speakOn, voice: state.voice });
    },
    /** The page was hidden or left: as close(). */
    pageHidden() {
      this.close();
    },
  };
}
