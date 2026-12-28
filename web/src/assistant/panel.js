/**
 * The assistant on the page: talk or type, a written transcript, and buttons for whatever has an effect. It draws the
 * page's one companion (./core.js) and holds no conversation of its own, so the drawer and the companion's page
 * always show the same one. What it is doing also goes to the pet, as the event `vigilia:assistant-state` (./core.js).
 */

import { icon } from "../ui/icons.js";
import { PROBLEMS } from "./core.js";
import { STATES, entryView, spans } from "./view.js";

const IDEAS = ["Find a pharmacy and take me there", "Will it rain?", "What is my monitoring status?", "Is my microphone working?"];
const BARS = 48;

/** @param host the element to fill · @param companion ./core.js · @param ideas example requests to press */
export function mountAssistant(host, companion, { ideas = IDEAS } = {}) {
  host.classList.add("va");
  host.innerHTML = `<div class="va-status"><span class="va-dot" aria-hidden="true"></span><span class="va-where"></span></div>
    <p class="va-problem small" role="status" hidden></p>
    <ol class="va-log" aria-live="polite" aria-relevant="additions"></ol>
    <p class="va-now small muted" role="status" hidden></p>
    <div class="va-ideas">${ideas.map((idea, i) => `<button type="button" class="sm" data-idea="${i}">${idea}</button>`).join("")}</div>
    <div class="va-voice">
      <canvas class="va-wave" height="56" aria-hidden="true"></canvas>
      <div class="va-talk-row">
        <button type="button" class="va-talk primary" aria-describedby="va-hint" disabled>${icon("mic")}<span></span></button>
        <button type="button" class="va-stop" hidden>${icon("stop")}<span>Stop speaking</span></button>
      </div>
      <p class="tiny muted" id="va-hint">Hold the button, or hold the space bar while it is selected.</p>
      <label class="check va-hands"><input type="checkbox" role="switch"><span><b>Listen for “Hey Vigilia”</b><br><span class="tiny muted">The microphone then stays on until you switch it off. Every sentence that does not begin with “Hey Vigilia” is dropped at once: not kept and not sent.</span></span></label>
      <div class="va-live" hidden><button type="button" class="va-live-talk">${icon("mic")}<span>Talk live with Gemini</span></button>
        <p class="tiny muted">For everyday talk, over the internet. While it is on, your voice and words go to Google and use your credit. It ends when you ask for help or start a journey.</p></div>
      <p class="tiny muted va-live-missing" hidden>Live talk with Gemini needs your own Google key. The file voice/README.md says how.</p>
    </div>
    <form class="va-form"><label class="sr-only" for="va-text">Type a request</label>
      <span class="input"><input id="va-text" name="text" maxlength="300" autocomplete="off" placeholder="Type a request"></span>
      <button type="submit" aria-label="Send">${icon("send")}</button></form>
    <p class="tiny muted">I cannot call anyone and I am not an emergency service. In danger, call 112.</p>`;
  const $ = (s) => host.querySelector(s);
  const log = $(".va-log"), talk = $(".va-talk"), hush = $(".va-stop"), wave = $(".va-wave"), hands = $(".va-hands input"), doing = $(".va-now");
  const { client } = companion;
  const levels = new Float32Array(BARS);
  let where = "";

  function put(entry) {
    const item = entryView(entry, (action) => companion.press(action));
    log.append(item);
    while (log.children.length > 40) log.firstChild.remove();
    log.scrollTop = log.scrollHeight;
    $(".va-ideas").hidden = true;
  }
  for (const line of companion.talk.now.lines) put(line); // the conversation of this visit goes on

  function draw() {
    const now = companion.doing;
    host.dataset.state = now;
    talk.querySelector("span").textContent = companion.holding ? "Listening, release to send" : ["listening", "thinking", "speaking"].includes(now) ? STATES[now] : "Press and hold to talk";
    hush.hidden = now !== "speaking" && now !== "thinking";
    hands.checked = companion.listensForPhrase;
    const live = client.live;
    $(".va-live").hidden = !live && !companion.mayTalkLive;
    $(".va-live-talk span").textContent = live ? "End the live talk" : "Talk live with Gemini";
    host.dataset.live = live;
    talk.hidden = $(".va-hands").hidden = $("#va-hint").hidden = live;
    if (!live) $(".va-hands").hidden = !companion.status?.voice || companion.visitor;
    $(".va-where").textContent = live ? "Live with Gemini, over the internet" : where;
    if (now !== "thinking") doing.hidden = true;
  }

  function paint() {
    if (!host.isConnected || host.closest("[hidden]")) return;
    const context = wave.getContext("2d"), width = (wave.width = wave.clientWidth * devicePixelRatio), height = (wave.height = 56 * devicePixelRatio);
    const step = width / BARS, style = getComputedStyle(host);
    context.fillStyle = style.getPropertyValue(client.state === "speaking" ? "--context" : "--teal");
    for (let i = 0; i < BARS; i += 1) {
      const tall = Math.max(2 * devicePixelRatio, levels[i] * height);
      context.globalAlpha = levels[i] > 0.02 ? 1 : 0.35;
      context.fillRect(i * step, (height - tall) / 2, step * 0.5, tall);
    }
  }
  let moving = 0;
  function animate() {
    levels.copyWithin(0, 1);
    levels[BARS - 1] = client.level();
    paint();
    const live = !host.closest("[hidden]") && (client.listening || client.playing.size || levels.some((v) => v > 0.02));
    moving = live ? requestAnimationFrame(() => setTimeout(animate, 30)) : 0;
  }
  const move = () => (moving ||= requestAnimationFrame(animate));

  companion.addEventListener("entry", ({ detail }) => {
    doing.hidden = true;
    put(detail);
  });
  companion.addEventListener("working", ({ detail }) => {
    doing.textContent = detail.text;
    doing.hidden = false;
  });
  companion.addEventListener("state", () => {
    draw();
    move();
  });
  companion.addEventListener("handsfree", draw);
  companion.addEventListener("live", draw);
  $(".va-live-talk").onclick = () => companion.talkLive(!client.live);
  companion.addEventListener("status", ({ detail }) => {
    const talks = Boolean(detail.voice); // speech works even while the language model is missing
    talk.disabled = !talks;
    hands.disabled = !detail.handsFree;
    host.dataset.service = talks ? "on" : "off";
    $(".va-hands").hidden = !talks || companion.visitor;
    $(".va-live-missing").hidden = !talks || companion.visitor || detail.live !== false;
    where = talks ? (detail.ready ? "Running on this computer" : "Running on this computer, without the language model") : "Typed requests only";
    $(".va-problem").replaceChildren(...spans(PROBLEMS[detail.problem] ?? ""));
    $(".va-problem").hidden = !PROBLEMS[detail.problem];
    host.dispatchEvent(new CustomEvent("va-status", { detail, bubbles: true }));
    draw();
    paint();
  });

  talk.addEventListener("pointerdown", (event) => {
    if (talk.disabled) return;
    talk.setPointerCapture(event.pointerId);
    companion.begin();
  });
  for (const over of ["pointerup", "pointercancel", "blur"]) talk.addEventListener(over, () => companion.end());
  talk.addEventListener("keydown", (event) => {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    if (!event.repeat) companion.begin();
  });
  talk.addEventListener("keyup", () => companion.end());
  talk.addEventListener("contextmenu", (event) => event.preventDefault()); // a long press on a phone
  hush.onclick = () => companion.quiet();
  hands.onchange = () => companion.handsfree(hands.checked);

  $(".va-form").onsubmit = (event) => {
    event.preventDefault();
    const text = event.target.text.value.trim();
    if (!text) return;
    event.target.reset();
    companion.ask(text);
  };
  $(".va-ideas").onclick = ({ target }) => {
    const idea = target.closest("[data-idea]");
    if (idea) companion.ask(ideas[idea.dataset.idea]);
  };
  draw();

  return {
    check: () => companion.check(),
    close: () => companion.close(),
    ask: (text) => companion.ask(text),
    /** Whether the conversation is on the screen now. */
    visible() {
      const box = log.getBoundingClientRect();
      return log.offsetParent !== null && box.bottom > 80 && box.top < innerHeight - 80;
    },
    focus: () => (talk.disabled ? $("#va-text") : talk).focus(),
  };
}
