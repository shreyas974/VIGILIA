/**
 * The VIGILIA assistant on every signed-in page. First and foremost it is the Guide (../guide/):
 * picture cards, push-to-talk understood on the device, and optional read-aloud, all local, with
 * nothing sent anywhere. Below it, folded and labelled as optional AI, typed questions are
 * answered by Google's Gemini through Firebase AI Logic (free tier). It explains VIGILIA, the current page and what the person sees on
 * it. It cannot act: it never contacts anyone, records anything or sees the person's position.
 *
 * Safety comes first and does not depend on the model: a message that sounds like danger shows
 * "Call 112" and Nearby help at once, before any answer. Questions are sent to Google, so the panel
 * says so and asks people not to share private details; the chat is kept only in this page.
 *
 * Pages describe what is on screen with `setAssistantContext(text)`; nothing else is sent.
 */

import { currentPet, petSvg } from "./pets.js";
import { guardAnswer } from "../assistant-guard.js";
import { log } from "../log.js";
import { esc, icon } from "./shell.js";
import { play } from "./motion.js";
import { setTheme } from "./theme.js";
import { setLanguage } from "../i18n.js";
import { pageTool, selectPageTool } from "../guide/voice-actions.js";
import { mountGuide } from "../guide/panel.js";
import { glyph } from "../guide/icons.js";
import { say } from "../guide/strings.js";

// Tried in order: a model that is not offered, busy or slower than TIMEOUT_MS before its first words
// falls through to the next (on the free tier the light model answers in about 2 s).
const MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-2.5-flash"];
const TIMEOUT_MS = 25000;
const MAX_INPUT = 500;
const MAX_TURNS = 30;
const DANGER = /\b(help me|danger|unsafe|not safe|attack|assault|follow(ing|ed) me|stalk|harass|scared|afraid|hurt|injur|bleed|kidnap|emergency|threat|rape|abuse|unconscious|accident|bachao)\b|ಸಹಾಯ|ಅಪಾಯ|ಭಯ/i;

// The system instruction, in role-scoped parts. Example answers anchor tone and length, and show
// the three things that matter most: point to the app, never claim to act, and send people to 112.
const ROLE = "You are the VIGILIA assistant inside the VIGILIA web app, a student research prototype from SKIT (Bengaluru) about context-aware personal-safety check-ins. You explain the app and what the person sees on screen. You cannot do anything in the app.";

const FACTS = `What VIGILIA is and does:
- A session is live and needs an account: it listens through the microphone with the tested sound model (v1) and follows the person's GPS (the route model compares it with a usual route they remembered); sound is analysed on the device and never recorded or sent. It runs VIGILIA's real decision engine in the browser. Live sessions have not yet been through an ethics review.
- The engine combines evidence over time and moves between levels: L0 monitoring, L1 a check-in ("Are you okay?"), L2 an alert to trusted contacts is recorded, L3 it asks the person to approve sharing location, L4 the person confirms an emergency and the phone's dialler can open 112. Silence alone never goes above L1. It does not alert on one brief sound: evidence must persist. The person always decides the next step.
- "Why this check-in?" on the session page shows which evidence led to a check.
- Trusted contacts join only by accepting a one-time invitation link that expires after 7 days; either side can end the link. When a person asks for help themself in a live session ("I need help", help options at a check-in, or confirming an emergency), their accepted contacts see the request in their VIGILIA app (Contacts page, a badge, and a browser notification if allowed), with the location only if the person approves sharing. It is not an SMS, push message or call. Alerts the engine raises on its own are recorded, never delivered.
- Nearby help lists hospitals, police stations and pharmacies across the Bengaluru districts (Urban, Rural and South) from OpenStreetMap on a live map, with a Call button where OpenStreetMap has a number. The position stays on the device; only map images come from OpenStreetMap. A laptop without GPS can only guess its position roughly, so people can type their area ("Set where I am").
- The overview shows the real streets around the person's live location and the nearest police station and hospital.
- No audio is recorded or stored. Saved sessions keep only times, levels, reasons and estimates. People can delete their account and all data in Settings.
- Activity lists past check-ins and recorded alerts. Research shows the study's tested results, including the tests that did not pass.
- Where things are (the bar at the top on a computer, the bottom bar on a phone): Home (overview), Session (start a live session), Contacts (invite and manage trusted contacts, and people you look out for), Activity, Nearby help, Research, Settings (name, language, sign out, delete account) and Help (questions and answers). "I need help" is on the session page.`;

const RULES = `How to answer:
- Short, warm, plain language; at most about 120 words unless asked for more. Use simple lists when they help. Answer in the language the person writes in (English or Kannada).
- If anyone may be in danger or hurt: tell them to call 112 now (India's emergency number; 108 ambulance, 181 women's helpline) and to go towards people and light. Never suggest waiting for VIGILIA.
- Never say or imply that you have alerted, called, messaged, shared, saved or changed anything, or that you will. Tell people where to tap instead.
- Give no phone numbers except 112, 100, 101, 102, 108, 181, 1091 and 1098. For any place's number, point to its Call button in Nearby help.
- You do not know where the person is. Never ask for their address, phone number, location or other private details.
- No medical, legal or financial diagnosis; give general safety guidance and point to professionals.
- If you are not sure, say so. Do not invent features, numbers or places.`;

const EXAMPLES = `Examples of good answers:
Person: Why did it check on me? [screen: Level L1 (Check-in): From the evidence so far.]
Assistant: The sound model heard something unusual for long enough that the engine asked "Are you okay?". That's level L1, a check-in only: nothing is sent to anyone. Tap "Why this check-in?" on the session page to see exactly which evidence led to it.
Person: Someone is following me near Majestic.
Assistant: Please call 112 now. Walk towards people and light, like a shop or a bus stand, and stay on the phone. I can't contact anyone for you, and VIGILIA's alerts are not delivered yet, so don't wait for it.
Person: Can you send my location to my sister?
Assistant: I can't send or share anything. If she's your trusted contact, ask for help in a live session ("I need help"): she sees your request in her VIGILIA app, and your location if you approve sharing. In an emergency, call 112.
Person: What's the number of the nearest hospital?
Assistant: I don't know numbers myself. Open Nearby help: each hospital with a known number has a Call button. For an ambulance, call 108.`;

const INSTRUCTION = [ROLE, FACTS, RULES, EXAMPLES].join("\n\n");
const KEEP_MESSAGES = 12; // the last six exchanges: enough for follow-ups, small enough to stay fast
const SCREEN = /\n\n\[What the person's screen shows now:[\s\S]*\]$/;

let context = "";
let verified = [];
/**
 * What the current page shows, in a sentence or two, for the assistant to refer to. `numbers` are
 * phone numbers the page itself shows (from OpenStreetMap): they stay on the device and only tell
 * the answer check which numbers are real.
 */
export function setAssistantContext(text, { numbers = [] } = {}) {
  context = String(text ?? "").slice(0, 1500);
  verified = numbers.filter(Boolean).slice(0, 50);
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const errorText = (error) => `${error?.code ?? ""} ${error?.name ?? ""} ${error?.message ?? ""}`;
/** Worth another try on the same model: busy, rate-limited, timed out or a dropped connection. */
const TRANSIENT = /\b(429|500|502|503|504)\b|overloaded|unavailable|exhausted|timed? ?out|abort|network|fetch-error/i;
/** Not offered at all: go straight to the next model. */
const MISSING = /\b404\b|not found|is not supported/i;

const SUGGESTIONS = {
  sessions: ["Why did VIGILIA check on me?", "What do the levels L0–L4 mean?"],
  nearby: ["Which place should I go to first?", "Is my location sent anywhere?"],
  contacts: ["How do trusted contacts work?", "Are alerts really sent?"],
  default: ["What can VIGILIA do?", "What is kept private?"],
};

/** Simple, safe formatting: paragraphs, "- " lists and **bold**, from escaped text. */
function format(text) {
  const lines = esc(text).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").split("\n");
  let html = "";
  let list = false;
  for (const line of lines) {
    const item = line.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)/);
    if (item && !list) html += "<ul>";
    if (!item && list) html += "</ul>";
    list = Boolean(item);
    if (item) html += `<li>${item[1]}</li>`;
    else if (line.trim()) html += `<p>${line}</p>`;
  }
  return html + (list ? "</ul>" : "");
}

/**
 * Add the assistant to the page: the Guide first (picture cards, push-to-talk on the device,
 * optional read-aloud; see ../guide/), and typed questions to Gemini folded below it, labelled as
 * optional AI. Nothing heard by the Guide is ever passed to the typed chat. `local` is true on the
 * emulators.
 */
export function mountAssistant({ page, firebaseApp, local }) {
  const lang = () => (document.documentElement.lang === "kn" ? "kn" : "en");
  const g = (key) => esc(say(lang(), key));
  const launcher = document.createElement("button");
  launcher.type = "button";
  launcher.className = "assistant-launch";
  launcher.setAttribute("aria-expanded", "false");
  launcher.setAttribute("aria-controls", "assistant");
  launcher.setAttribute("translate", "no");
  const panel = document.createElement("section");
  panel.className = "assistant";
  panel.id = "assistant";
  panel.hidden = true;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-labelledby", "assistant-title");
  const ideas = SUGGESTIONS[page] ?? SUGGESTIONS.default;
  const includeAi = page !== "companion";
  const aiBlock = includeAi
    ? `<details class="ai-help">
    <summary><span translate="no" data-ai-title></span>${icon("chevron")}</summary>
    <p class="tiny muted" translate="no" data-ai-note></p>
    <p class="tiny muted">AI answers from Google Gemini. Not an emergency service.</p>
    <div class="assistant-log" aria-live="polite">
      <div class="msg bot"><p>Hi. I can explain VIGILIA, this page and your session. If you are in danger, call <a href="tel:112"><b>112</b></a> now.</p></div>
    </div>
    <div class="assistant-ideas">${ideas.map((q) => `<button type="button" class="chip" data-ask="${esc(q)}">${esc(q)}</button>`).join("")}</div>
    <form class="assistant-form" autocomplete="off"><label class="sr-only" for="assistant-input">Your question</label><textarea id="assistant-input" rows="1" maxlength="${MAX_INPUT}" placeholder="Ask about VIGILIA…" enterkeyhint="send"></textarea><button type="submit" class="primary icon-button" aria-label="Send">${icon("arrow")}</button></form>
    <p class="tiny muted assistant-note">Questions go to Google. Don't share names, addresses or other private details.</p>
    </details>`
    : "";
  panel.innerHTML = `<header class="assistant-head" translate="no"><span class="assistant-mark">${glyph("guide")}</span><div><h2 id="assistant-title" tabindex="-1"></h2></div><button type="button" class="icon-button" data-close>${icon("x")}</button></header>
    <div class="assistant-scroll">
    <div class="guide-host"></div>
    ${aiBlock}
    </div>`;
  const inlineSlot = page === "home"
    ? document.querySelector("#stop-talk [data-guide-entry]")
    : page === "companion"
      ? document.querySelector(".companion-workspace [data-guide-entry]")
      : null;
  document.body.append(launcher);
  if (inlineSlot) {
    inlineSlot.classList.remove("guide-entry");
    inlineSlot.classList.add("main-voice-slot");
    inlineSlot.removeAttribute("data-guide-entry");
    inlineSlot.innerHTML = `<button class="primary" type="button" data-open-guide>${glyph("mic")}<span data-reopen translate="no"></span></button>`;
    inlineSlot.append(panel);
    panel.classList.add("assistant-inline");
    panel.removeAttribute("role");
    panel.hidden = false;
    launcher.setAttribute("aria-expanded","true");
    launcher.classList.add("open");
  } else document.body.append(panel);
  const guide = mountGuide(panel.querySelector(".guide-host"), { mode: "app", page, onCommand: runVoiceTool, voiceFirst: Boolean(inlineSlot) });
  if (page === "home" && inlineSlot) {
    // on the overview it is one stop of many: it may listen once somebody has come there by themself
    const seen = new IntersectionObserver((entries) => {
      if (!entries.at(-1).isIntersecting || "touring" in document.body.dataset) return;
      seen.disconnect();
      guide.startOnEntry();
    }, { threshold: 0.4 });
    seen.observe(panel);
  } else if (inlineSlot) guide.startOnEntry();
  function runVoiceTool(id) {
    // This code never forwards a spoken phrase to the optional typed AI.
    if (id === "close") { open(false); return true; }
    if (id === "light" || id === "dark") { setTheme(id); return true; }
    if (id === "english" || id === "kannada") { setLanguage(id === "english" ? "en" : "kn"); return true; }
    const tool = pageTool(id);
    if (!tool) return false;
    if (tool[0] === page) {
      if (tool[2] && !selectPageTool(document,id,page)) return "message.tapRequired";
      open(false);
    } else location.assign(tool[2] ? `${tool[1]}?view=${encodeURIComponent(id)}` : tool[1]);
    return true;
  }

  // The Guide's own words follow the page language (its dictionary, not the page translator).
  function label() {
    launcher.innerHTML = `<span class="launch-pet" data-pet-art data-pet-class="launch-pet-svg">${petSvg(currentPet(), { className: "launch-pet-svg" })}</span><span>${g("guide.open")}</span>`;
    if (inlineSlot) inlineSlot.querySelector("[data-reopen]").textContent = say(lang(), "guide.open");
    panel.querySelector("#assistant-title").textContent = say(lang(), "guide.title");
    panel.querySelector("[data-close]").setAttribute("aria-label", say(lang(), "guide.close"));
    const aiTitle = panel.querySelector("[data-ai-title]");
    if (aiTitle) aiTitle.textContent = say(lang(), "ai.title");
    const aiNote = panel.querySelector("[data-ai-note]");
    if (aiNote) aiNote.textContent = say(lang(), "ai.note");
    for (const entry of document.querySelectorAll("[data-guide-entry]")) {
      entry.setAttribute("translate", "no");
      entry.setAttribute("aria-label", say(lang(), "guide.title"));
      entry.innerHTML = `<span class="guide-pic" aria-hidden="true">${glyph("guide", "pic")}</span><div><h2>${g("guide.entry.title")}</h2><p>${g("guide.entry.line")}</p></div><button type="button" class="primary lg guide-start" data-open-guide>${glyph("mic")}${g("guide.open")}</button>`;
    }
  }
  label();
  addEventListener("vigilia:language", label);

  const thread = panel.querySelector(".assistant-log");
  const form = panel.querySelector("form");
  const input = panel.querySelector("textarea");
  const send = form?.querySelector("button") ?? null;
  let chat = null;
  let model = 0;
  let busy = false;
  let turns = 0;
  let opener = launcher;

  function bubble(cls, html) {
    const div = document.createElement("div");
    div.className = `msg ${cls}`;
    div.innerHTML = html;
    thread.append(div);
    play(div, "new");
    thread.scrollTop = thread.scrollHeight;
    return div;
  }

  function scrollBehavior() {
    return globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ? "auto" : "smooth";
  }

  function open(show) {
    if (show === !panel.hidden) {
      if (show) {
        panel.scrollIntoView?.({ behavior: scrollBehavior(), block: "center" });
        play(panel, "arrive");
        panel.querySelector("#assistant-title").focus({ preventScroll: true });
      }
      return;
    }
    panel.hidden = !show;
    launcher.setAttribute("aria-expanded", String(show));
    launcher.classList.toggle("open", show);
    if (show) {
      if (panel.classList.contains("assistant-inline")) {
        panel.scrollIntoView?.({ behavior: scrollBehavior(), block: "center" });
      }
      play(panel, "arrive");
      panel.querySelector("#assistant-title").focus({ preventScroll: true });
      guide.refresh();
    } else {
      guide.close(); // stops listening and speaking, and forgets what was heard
      const fallback = inlineSlot?.querySelector("[data-open-guide]") ?? launcher;
      (opener?.isConnected && opener !== launcher ? opener : fallback).focus();
    }
  }
  launcher.onclick = () => {
    opener = launcher;
    open(panel.hidden);
  };
  document.addEventListener("click", (event) => {
    const button = event.target.closest?.("[data-open-guide]");
    if (!button) return;
    const menu = button.closest?.(".workspace-menu");
    if (menu) menu.open = false;
    opener = button;
    open(true);
  });
  panel.querySelector("[data-close]").onclick = () => open(false);
  panel.addEventListener("keydown", (event) => {
    if (event.key === "Escape") open(false);
  });

  async function session(history = []) {
    if (chat) return chat;
    const { getAI, getGenerativeModel, GoogleAIBackend } = await import("/vendor/firebase/firebase-ai.js");
    const ai = getAI(firebaseApp, { backend: new GoogleAIBackend() });
    const generative = getGenerativeModel(ai, {
      model: MODELS[model],
      systemInstruction: INSTRUCTION,
      generationConfig: { maxOutputTokens: 600, temperature: 0.4 },
    }, { timeout: TIMEOUT_MS });
    chat = generative.startChat({ history });
    return chat;
  }

  /** Keep the last exchanges only, without the screen descriptions sent with earlier questions. */
  async function compact() {
    const history = (await chat?.getHistory().catch(() => [])) ?? [];
    let kept = history.slice(-KEEP_MESSAGES).map((c) =>
      c.role === "user" ? { ...c, parts: c.parts.map((p) => (p.text ? { ...p, text: p.text.replace(SCREEN, "") } : p)) } : c,
    );
    while (kept.length && kept[0].role !== "user") kept = kept.slice(1); // a history starts with the person
    chat = null;
    await session(kept);
  }

  /** Stream an answer, checked as it arrives; retry busy models with backoff, then try the next. */
  async function answer(question, reply) {
    const screen = context ? `\n\n[What the person's screen shows now: ${context}]` : "";
    const started = performance.now();
    let text = "";
    let firstWordsMs = null;
    let attempt = 0;
    for (;;) {
      try {
        const result = await (await session()).sendMessageStream(question + screen);
        for await (const chunk of result.stream) {
          text += chunk.text();
          firstWordsMs ??= Math.round(performance.now() - started);
          reply.innerHTML = format(guardAnswer(text, { allowed: verified }).text);
          thread.scrollTop = thread.scrollHeight;
        }
        const { flags } = guardAnswer(text, { allowed: verified });
        if (!text.trim()) reply.innerHTML = "<p>I don't have an answer to that. Try asking another way.</p>";
        log("ai.answer", { model: MODELS[model], ms: Math.round(performance.now() - started), firstWordsMs, chars: text.length, attempt, flags });
        try {
          performance.measure("vigilia:ai.answer", { start: started, end: performance.now() });
        } catch {
          /* older browsers */
        }
        await compact();
        return;
      } catch (error) {
        // Only before any words arrived, so a reply is never doubled.
        const why = errorText(error);
        if (text) throw error;
        if (TRANSIENT.test(why) && attempt < 2) {
          attempt += 1;
          log("ai.retry", { model: MODELS[model], attempt, code: error?.code ?? "error" });
          await wait(700 * 2 ** (attempt - 1) + Math.random() * 300);
          continue;
        }
        if ((TRANSIENT.test(why) || MISSING.test(why)) && model < MODELS.length - 1) {
          const history = (await chat?.getHistory().catch(() => [])) ?? [];
          model += 1;
          attempt = 0;
          chat = null;
          await session(history);
          log("ai.fallback", { model: MODELS[model] });
          continue;
        }
        throw error;
      }
    }
  }

  async function ask(question) {
    question = question.trim().slice(0, MAX_INPUT);
    if (!question || busy) return;
    bubble("me", `<p>${esc(question)}</p>`);
    input.value = "";
    if (DANGER.test(question)) {
      bubble("urgent", `<p><b>If you are in danger, call 112 now.</b> Go towards people and light.</p><div class="row-actions"><a class="btn danger sm" href="tel:112">${icon("phone")}Call 112</a><a class="btn sm" href="/nearby">${icon("nearby")}Nearby help</a></div>`);
    }
    if (local) {
      bubble("bot", "<p>The assistant answers on the live site only; on this computer the app uses test servers without AI.</p>");
      return;
    }
    if (turns >= MAX_TURNS) {
      bubble("bot", "<p>That's the limit for this conversation. Reload the page to start a new one.</p>");
      return;
    }
    turns += 1;
    busy = true;
    send.disabled = true;
    const reply = bubble("bot", '<p class="typing" aria-label="Thinking"><span></span><span></span><span></span></p>');
    try {
      await answer(question, reply);
    } catch (error) {
      const why = errorText(error);
      log("ai.error", { model: MODELS[model], code: error?.code ?? "error" });
      reply.innerHTML = /\b401\b|unauthenticated/i.test(why)
        ? "<p>Please sign in again to use the assistant.</p>"
        : /api-not-enabled|\b403\b|permission denied/i.test(why)
          ? "<p>The assistant isn't switched on for this project yet.</p>"
          : /quota|429|exhausted/i.test(why)
            ? "<p>The assistant is busy right now. Try again in a minute.</p>"
            : "<p>The assistant couldn't answer just now. Check your connection and try again.</p>";
    } finally {
      busy = false;
      send.disabled = false;
    }
  }

  if (form && input) {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      ask(input.value);
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        ask(input.value);
      }
    });
    input.addEventListener("input", () => {
      input.style.height = "auto";
      input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
    });
    for (const chip of panel.querySelectorAll("[data-ask]")) chip.onclick = () => ask(chip.dataset.ask);
  }
}
