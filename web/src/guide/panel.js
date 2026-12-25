/**
 * The Guide on screen: picture cards anyone can tap, a push-to-talk button, an optional read-aloud
 * switch, and a status line that says what is happening and in which language. Drawn from the
 * controller's state (controller.js), in the Guide's own English or Kannada (strings.js).
 *
 * Voice is off on the session page and whenever a live session is running or starting, so the
 * Guide never listens alongside it. Hiding or leaving the page stops listening and speaking and
 * clears what was heard. Nothing is stored or sent.
 */

import { createGuide, messageKey } from "./controller.js";
import { localeFor } from "./speech.js";
import { say } from "./strings.js";
import { WALK_MINUTES } from "./intents.js";
import { makeVoiceStartup, voiceOnOpen, setVoiceOnOpen } from "./voice-startup.js";
import { glyph } from "./icons.js";

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const pageLang = () => (document.documentElement.lang === "kn" ? "kn" : "en");
const CARD_ICON = { home: "home", walk: "walk", contacts: "contacts", nearby: "nearby", activity: "activity", settings: "settings" };
let guideSeq = 0;

/** A live session is running or starting on this page (session.js exposes it for diagnostics). */
function sessionBusy() {
  if (document.body.dataset.workspace !== "sessions") return false;
  try {
    if (globalThis.vigiliaSession?.session && !globalThis.vigiliaSession.session.controller?.ended) return true;
  } catch {
    /* not on the session page */
  }
  if (document.querySelector("#start")?.disabled) return true;
  return [...document.querySelectorAll('[data-view="active"], [data-view="check"]')].some((view) => !view.hidden);
}

/**
 * Draw the Guide into `root`. `mode` is "app" or "public"; `page` is the shell's page id.
 * Returns { guide, refresh, focusStart, close }.
 */
export function mountGuide(root, { mode = "app", page = "", onCommand, voiceFirst = false, onStateChange } = {}) {
  const micNoteId = `guide-mic-note-${++guideSeq}`;
  const statusTextId = `guide-status-text-${guideSeq}`;
  const voiceOffHere = () => page === "sessions" && sessionBusy();
  root.classList.add("guide");
  if (voiceFirst) root.classList.add("guide-first");
  root.setAttribute("translate", "no");
  root.innerHTML = voiceFirst
    ? `<div class="guide-bar">
        <div class="guide-controls-row"><div class="guide-controls"></div><div class="guide-secondary-slot"></div></div>
        <div class="guide-install-slot"></div>
        <p class="guide-status" role="status" aria-live="polite"><span id="${statusTextId}" data-status-text></span></p>
      </div>
      <div data-heard></div><div class="guide-body"></div>`
    : `<div class="guide-bar">
        <p class="guide-status" role="status" aria-live="polite"><span class="guide-lang"></span><span id="${statusTextId}" data-status-text></span></p>
        <div class="guide-controls"></div></div>
      <div data-heard></div><div class="guide-body"></div><p class="guide-private"></p>`;
  let lastPhase = null;
  let drawnBody = "";
  let lastRendered = null;
  const renderKey = (s) => JSON.stringify([s.phase, s.selected, s.heard, s.minutes, s.note, s.message, s.choices, s.voice, s.locale, s.speakOn]);
  const notifyState = (next) => {
    onStateChange?.(next);
    root.dispatchEvent(new CustomEvent("vigilia:guide-state", { bubbles: true, detail: next }));
  };

  const guide = createGuide({
    env: globalThis,
    mode,
    getLang: pageLang,
    isBlocked: () => document.hidden || voiceOffHere(),
    onCommand,
    navigate: (path) => location.assign(path),
    onChange: (next) => {
      const key = renderKey(next);
      if (key !== lastRendered) {
        lastRendered = key;
        draw();
      }
      notifyState(next);
    },
  });

  const t = (key) => say(pageLang(), key);
  const startup = makeVoiceStartup({
    visible: () => !document.hidden && root.getClientRects().length > 0,
    allowed: () => voiceFirst && !voiceOffHere() && guide.state.voice === "available",
    start: () => guide.talk(),
  });
  let picturesOpen = null;
  let autoNotSaved = false;
  function autoLabel() {
    if (!voiceFirst) return;
    const on=voiceOnOpen();
    const button=root.querySelector("[data-auto]");
    if (!button) return;
    button.setAttribute("aria-pressed",String(on));
    button.textContent=t(on ? "auto.on" : "auto.off");
    const note = root.querySelector(".guide-auto p");
    if (note) note.textContent=t(autoNotSaved ? "auto.notSaved" : "auto.note");
  }

  function statusText(state) {
    if (voiceOffHere()) return t("talk.sessionPage");
    if (state.phase === "blocked") return t("talk.blocked");
    if (state.phase === "listening") return t("talk.listening");
    if (state.message) return t(messageKey(state.message));
    if (state.phase === "emergency") return t("emergency.title");
    if (state.phase === "result" || state.phase === "preview") return t(`card.${state.selected}`);
    if (voiceFirst) return t(["downloadable", "unsupported", "unavailable"].includes(state.voice) ? `voice.${state.voice}` : "auto.prompt"); // never "say…" without a voice
    return t(mode === "public" ? "guide.public" : "guide.intro");
  }

  function cards(choices) {
    const list = choices.map((card) => `<li><button type="button" class="guide-card" data-card="${card}">
        <span class="guide-pic" data-tone="${card}">${glyph(CARD_ICON[card], "pic")}</span>
        <b>${esc(t(`card.${card}`))}</b><span class="guide-line">${esc(t(`line.${card}`))}</span></button></li>`).join("");
    const sos = `<li><a class="guide-card sos" href="tel:112"><span class="guide-pic">${glyph("phone", "pic")}</span><b>${esc(t("emergency.card"))}</b><span class="guide-line">${esc(t("emergency.cardLine"))}</span></a></li>`;
    return `<ul class="guide-cards" role="list">${list}${sos}</ul>`;
  }

  function detail(state) {
    const card = state.selected;
    const note = state.note ? `<p class="guide-note">${esc(t(`note.${state.note}`))}</p>` : "";
    const plan = card === "walk" && !voiceOffHere() ? `<fieldset class="guide-plan">
      <legend>${esc(t("plan.title"))}</legend>
      <div class="guide-actions">${WALK_MINUTES.map((m) => `<button type="button" data-minutes="${m}" aria-pressed="${state.minutes === m}">${m} ${esc(t("plan.minutes"))}</button>`).join("")}</div>
      <p class="guide-line">${esc(t(state.minutes ? "plan.ready" : "plan.note"))}</p></fieldset>` : "";
    const actions = state.phase === "preview"
      ? `<p class="guide-line">${glyph("lock")}${esc(t("preview.needs"))}</p>
         <div class="guide-actions"><button type="button" class="primary lg" data-open>${glyph("arrow")}${esc(t("action.login"))}</button><a class="btn lg" href="/signup${card === "walk" && WALK_MINUTES.includes(state.minutes) ? `?next=${encodeURIComponent(`/session?checkin=${state.minutes}`)}` : ""}">${esc(t("action.signup"))}</a><button type="button" class="ghost lg" data-back>${glyph("back")}${esc(t("action.back"))}</button></div>`
      : `<div class="guide-actions"><button type="button" class="primary lg" data-open>${glyph("arrow")}${esc(t("action.open"))}</button><button type="button" class="ghost lg" data-back>${glyph("back")}${esc(t("action.back"))}</button></div>`;
    return `<div class="guide-detail"><span class="guide-pic big" data-tone="${card}">${glyph(CARD_ICON[card], "pic")}</span>
      <div class="guide-detail-text"><h3 tabindex="-1" data-focus>${esc(t(`card.${card}`))}</h3><p>${esc(t(`line.${card}`))}</p>${note}${plan}${actions}</div></div>`;
  }

  function emergency(state) {
    const note = state.note ? `<p class="guide-note">${esc(t(`note.${state.note}`))}</p>` : "";
    return `<div class="guide-emergency" role="group" aria-labelledby="guide-sos-title">
      <h3 id="guide-sos-title" tabindex="-1" data-focus>${esc(t("emergency.title"))}</h3>
      <p>${esc(t("emergency.line"))}</p>${note}
      <a class="btn danger lg guide-call" href="tel:112">${glyph("phone")}${esc(t("emergency.call"))}</a>
      <p class="guide-line">${esc(t("emergency.more"))}</p>
      <div class="guide-actions"><button type="button" data-read-sos${!voiceOffHere() && guide.canSpeak() ? "" : " disabled"}>${glyph("speaker")}${esc(t("emergency.readButton"))}</button>
      <a class="btn" href="${mode === "public" ? "/login?next=%2Fnearby" : "/nearby"}">${glyph("nearby")}${esc(t("card.nearby"))}</a>
      <button type="button" class="ghost" data-back>${glyph("back")}${esc(t("action.back"))}</button></div></div>`;
  }

  function draw() {
    const state = guide.state;
    lastRendered = renderKey(state);
    const lang = pageLang();
    const listening = state.phase === "listening";
    const busy = listening || state.message === "talk.checking";
    const speakable = !voiceOffHere() && guide.canSpeak();
    const voiceReady = !voiceOffHere() && !["unsupported", "unavailable", "downloadable", "downloading"].includes(state.voice);
    const kept = focusedSelector();
    const hadFocus = kept !== null || root.contains(document.activeElement);
    const content = state.phase === "emergency" ? emergency(state)
      : state.phase === "result" || state.phase === "preview" ? detail(state)
        : cards(state.choices);
    const choosing=!["emergency","result","preview"].includes(state.phase);
    const voiceUnavailable = voiceOffHere() || ["unsupported","unavailable","denied","downloadable"].includes(state.voice);
    const speakButtons = `<button type="button" class="guide-speak" data-speak aria-pressed="${state.speakOn}"${speakable ? "" : ` disabled title="${esc(t("speak.none"))}"`}>${glyph(state.speakOn ? "speaker" : "quiet")}<span>${esc(t(state.speakOn ? "speak.on" : "speak.off"))}</span></button>${state.speakOn ? `<button type="button" class="ghost" data-hush>${glyph("stop")}${esc(t("speak.stop"))}</button>` : ""}`;
    const moreControls = voiceFirst
      ? `<div class="guide-more"><span class="guide-lang">${esc(t("status.lang"))}</span><div class="guide-more-actions">${speakButtons}</div></div>`
      : "";
    const autoBlock = voiceFirst
      ? `<p class="guide-private">${glyph("lock")}${esc(t("talk.private"))}</p><div class="guide-auto"><button type="button" data-auto aria-pressed="${voiceOnOpen()}">${esc(t(voiceOnOpen() ? "auto.on" : "auto.off"))}</button><p>${esc(t(autoNotSaved ? "auto.notSaved" : "auto.note"))}</p></div>`
      : "";
    const body = voiceFirst
      ? choosing
        ? `<details class="guide-pictures"${picturesOpen ?? voiceUnavailable ? " open" : ""}><summary>${esc(t("auto.pictures"))}</summary><div class="guide-disclosure-body">${moreControls}${content}${autoBlock}</div></details>`
        : `${content}${moreControls}<p class="guide-private">${glyph("lock")}${esc(t("talk.private"))}</p>`
      : content;
    // The status line is one lasting live region: only its words change, so screen readers announce them.
    const status = root.querySelector(".guide-status");
    status.classList.toggle("is-listening", listening);
    status.lang = localeFor(lang);
    const statusLang = status.querySelector(".guide-lang");
    if (statusLang) statusLang.textContent = t("status.lang");
    const words = statusText(state);
    const said = status.querySelector("[data-status-text]");
    if (said.textContent !== words) said.textContent = words;
    const talkDisabled = !(voiceReady || busy);
    const talkReasonKey = !talkDisabled
      ? null
      : voiceOffHere()
        ? "talk.sessionPage"
        : state.message === "voice.installFailed"
          ? "voice.installFailed"
          : ["downloadable", "downloading", "unsupported", "unavailable"].includes(state.voice)
            ? `voice.${state.voice}`
            : null;
    const canInstall = !voiceOffHere() && (
      state.voice === "downloadable" ||
      (state.message === "voice.installFailed" && state.voice !== "unsupported" && state.voice !== "available" && state.voice !== "downloading")
    );
    const installLabel = state.message === "voice.installFailed" ? "voice.retryInstall" : "voice.install";
    const talkReasonText = talkReasonKey ? t(talkReasonKey) : "";
    const duplicateReason = voiceFirst && talkReasonText && talkReasonText === words;
    const describedBy = talkReasonKey ? (duplicateReason ? statusTextId : micNoteId) : null;
    root.querySelector(".guide-controls").innerHTML = `
      <button type="button" class="guide-mic${listening ? " is-listening" : ""}" data-talk aria-pressed="${busy}"${talkDisabled ? " disabled" : ""}${describedBy ? ` aria-describedby="${describedBy}"` : ""}>
        <span class="guide-mic-ring" aria-hidden="true"></span>${glyph(busy ? "stop" : "mic")}<span>${esc(t(busy ? "talk.cancel" : voiceFirst ? "auto.talk" : "talk.start"))}</span></button>
      ${voiceFirst ? "" : `${canInstall ? `<button type="button" data-install>${glyph("download")}${esc(t(installLabel))}</button>` : ""}${speakButtons}${talkReasonKey ? `<p class="guide-mic-note" id="${micNoteId}">${esc(talkReasonText)}</p>` : ""}`}`;
    const installSlot = root.querySelector(".guide-install-slot");
    if (installSlot) {
      installSlot.innerHTML = `${canInstall ? `<button type="button" data-install>${glyph("download")}${esc(t(installLabel))}</button>` : ""}${talkReasonKey && !duplicateReason ? `<p class="guide-mic-note" id="${micNoteId}">${esc(talkReasonText)}</p>` : ""}`;
    }
    root.querySelector("[data-heard]").innerHTML = state.heard ? `<p class="guide-heard"><span>${esc(t("talk.heard"))}:</span> <q lang="${localeFor(lang)}">${esc(state.heard)}</q></p>` : "";
    const holder = root.querySelector(".guide-body");
    if (drawnBody !== body) {
      holder.innerHTML = body;
      holder.querySelector("summary")?.addEventListener("click",()=>startup.cancel());
      holder.querySelector("details")?.addEventListener("toggle",(e)=>{picturesOpen=e.currentTarget.open;});
      drawnBody = body;
    }
    const priv = root.querySelector(":scope > .guide-private");
    if (priv) priv.innerHTML = `${glyph("lock")}${esc(t("talk.private"))}`;
    autoLabel();
    const moved = lastPhase !== null && state.phase !== lastPhase;
    lastPhase = state.phase;
    if (!hadFocus || !root.getClientRects().length) return; // focus is only kept, never taken
    // A new step (a card opened, the 112 card, back to the pictures) takes focus to its heading;
    // otherwise focus stays on the same control after the redraw (Talk while listening, for example).
    const target = moved && state.phase !== "listening" ? root.querySelector("[data-focus]") ?? root.querySelector(".guide-card") : (kept && root.querySelector(kept)) ?? root.querySelector("[data-talk]");
    target?.focus();
  }

  /** A selector for the focused control inside the Guide, to find it again after a redraw. */
  function focusedSelector() {
    const active = document.activeElement;
    if (!active || !root.contains(active)) return null;
    for (const name of ["talk", "speak", "hush", "install", "open", "back", "readSos", "auto"]) {
      if (name in active.dataset) return `[data-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}]`;
    }
    if (active.dataset.minutes) return `[data-minutes="${active.dataset.minutes}"]`;
    return active.dataset.card ? `[data-card="${active.dataset.card}"]` : null;
  }

  root.addEventListener("click", (event) => {
    const target = event.target.closest("button, a");
    if (!target || !root.contains(target)) return;
    if ("auto" in target.dataset) {
      if (!event.isTrusted) return;
      const enable=!voiceOnOpen();
      autoNotSaved=enable && !setVoiceOnOpen(enable);
      startup.cancel();
      if (!enable) { setVoiceOnOpen(false); guide.stop(); }
      else if (!autoNotSaved && guide.state.voice === "available" && !voiceOffHere()) guide.talk();
      autoLabel();
    }
    else if (target.dataset.card) { startup.cancel(); guide.pick(target.dataset.card); }
    else if ("minutes" in target.dataset) guide.setMinutes(Number(target.dataset.minutes));
    else if ("open" in target.dataset) guide.open();
    else if ("back" in target.dataset) guide.back();
    else if ("talk" in target.dataset) {
      startup.cancel();
      if (guide.state.phase === "listening" || guide.state.message === "talk.checking") guide.stop();
      else guide.talk();
    } else if ("install" in target.dataset) guide.install();
    else if ("speak" in target.dataset) {
      guide.setSpeak(!guide.state.speakOn);
      if (guide.state.speakOn) guide.readIntro();
    }
    else if ("hush" in target.dataset) guide.stop();
    else if ("readSos" in target.dataset) guide.readEmergency();
  });

  // Leaving or hiding the page ends listening and speaking, and clears what was heard.
  addEventListener("pagehide", () => { startup.cancel(); guide.pageHidden(); });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") { startup.cancel(); guide.pageHidden(); }
  });
  // A new language: stop anything in the old one, then redraw in the new one.
  addEventListener("vigilia:language", () => {
    startup.cancel();
    guide.stop();
    draw();
    if (!voiceOffHere()) guide.checkVoice();
  });
  // Voices arrive late in some browsers: redraw so the read-aloud switch can turn on.
  globalThis.speechSynthesis?.addEventListener?.("voiceschanged", () => draw());

  draw();
  notifyState(guide.state);
  return {
    guide,
    refresh: () => { draw(); return voiceOffHere() ? null : guide.checkVoice(); },
    focusStart: () => root.querySelector("[data-focus], .guide-card")?.focus(),
    startOnEntry: async () => {
      if (!voiceFirst || document.hidden) return false;
      await guide.checkVoice();
      return startup.start();
    },
    close: () => { startup.cancel(); guide.close(); },
  };
}
