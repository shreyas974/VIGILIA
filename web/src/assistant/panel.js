/**
 * The assistant on the page: talk or type, a written transcript, and buttons for whatever has an effect.
 *
 * Voice, speech recognition and the language model run in the local service (../../../voice/server.py),
 * which exists only on the computer VIGILIA is installed on. Without it the panel says so, and typed
 * requests are still recognised from the fixed list and answered from this page's state.
 */

import { language } from "../i18n.js";
import { icon } from "../ui/icons.js";
import { answerTo, factsFor } from "./answers.js";
import { VoiceClient, serviceStatus } from "./client.js";
import { mountDog } from "./dog.js";
import { loadRecogniser } from "./requests.js";
import { situation } from "./state.js";

const STATES = {
  off: "Press and hold to talk", ready: "Press and hold to talk", listening: "Listening", thinking: "Working it out", speaking: "Speaking",
};
const PROBLEMS = {
  hosted: "Voice and open conversation run only on a computer where VIGILIA is installed, so they are not available on this website. You can still type a request below.",
  "service-off": "The local voice service is not running on this computer. Start VIGILIA with START_VIGILIA.cmd to talk. You can still type a request below.",
  "ollama-off": "Ollama is not running on this computer, so I can answer fixed requests but not have a conversation.",
  "model-missing": "The language model Qwen3 4B is not installed on this computer, so I can answer fixed requests but not have a conversation.",
};
const ERRORS = { "turn-failed": "That did not work. Please try again.", ...PROBLEMS };
const IDEAS = ["What is my monitoring status?", "Is my microphone working?", "Find a nearby hospital", "What information are you using?"];
const BARS = 48;

const permission = (name) => navigator.permissions?.query({ name }).then((p) => p.state, () => null) ?? Promise.resolve(null);

/**
 * @param host the element to fill
 * @param read () => { contacts, online } from the readings
 * @param press what to do for a button on pages that do not offer it themselves: { help, start }
 * @param dog whether the dog is shown; not where somebody may need help quickly
 */
export function mountAssistant(host, { read, press: fallback, dog: withDog = false }) {
  host.classList.add("va");
  host.innerHTML = `${withDog ? '<div class="va-dog" aria-hidden="true"></div>' : ""}
    <div class="va-status"><span class="va-dot" aria-hidden="true"></span><span class="va-where"></span></div>
    <p class="va-problem small" role="status" hidden></p>
    <ol class="va-log" aria-live="polite" aria-relevant="additions"></ol>
    <div class="va-ideas">${IDEAS.map((idea, i) => `<button type="button" class="sm" data-idea="${i}">${idea}</button>`).join("")}</div>
    <div class="va-voice">
      <canvas class="va-wave" height="56" aria-hidden="true"></canvas>
      <div class="va-talk-row">
        <button type="button" class="va-talk primary" aria-describedby="va-hint" disabled>${icon("mic")}<span></span></button>
        <button type="button" class="va-stop" hidden>${icon("stop")}<span>Stop speaking</span></button>
      </div>
      <p class="tiny muted" id="va-hint">Hold the button, or hold the space bar while it is selected. The microphone is off the rest of the time.</p>
    </div>
    <form class="va-form"><label class="sr-only" for="va-text">Type a request</label>
      <span class="input"><input id="va-text" name="text" maxlength="300" autocomplete="off" placeholder="Type a request"></span>
      <button type="submit" aria-label="Send">${icon("send")}</button></form>
    <p class="tiny muted">I cannot call anyone and I am not an emergency service. In danger, call 112.</p>`;
  const $ = (s) => host.querySelector(s);
  const log = $(".va-log"), talk = $(".va-talk"), hush = $(".va-stop"), wave = $(".va-wave");
  const client = new VoiceClient(), dog = withDog ? mountDog($(".va-dog"), { level: () => client.level() }) : null;
  let status = null, holding = false, resume = null, reply = null, pressed = 0;
  const levels = new Float32Array(BARS);

  async function state() {
    const [micState, locationState] = await Promise.all([permission("microphone"), permission("geolocation")]);
    return { journey: situation().journey(), micState, locationState, ...read() };
  }

  function say(who, text, actions = []) {
    const item = document.createElement("li");
    item.className = `va-${who}`;
    const words = document.createElement("p");
    words.textContent = text;
    if (who === "me") words.translate = false;
    item.append(words);
    if (actions.length) {
      const row = document.createElement("div");
      row.className = "row-actions";
      for (const action of actions) {
        const el = document.createElement(action.href ? "a" : "button");
        el.className = `btn ${action.kind ?? ""}`;
        el.textContent = action.label;
        if (action.href) el.href = action.href;
        else {
          el.type = "button";
          el.onclick = () => (situation().press[action.press] ?? fallback[action.press])?.();
        }
        row.append(el);
      }
      item.append(row);
    }
    log.append(item);
    while (log.children.length > 40) log.firstChild.remove();
    log.scrollTop = log.scrollHeight;
    $(".va-ideas").hidden = true;
    return words;
  }

  async function respond(name) {
    const answer = answerTo(name, await state());
    say("it", answer.text, answer.actions);
    if (client.socket) {
      reply = "page"; // the words are on the page already; the service only speaks them
      client.send("say", { text: answer.text });
    }
  }

  /** While the assistant listens or speaks, a journey does not judge sound: it would hear the two of us. */
  function hold(on) {
    if (on) resume ??= situation().quiet();
    else {
      resume?.();
      resume = null;
    }
  }

  function draw() {
    const now = client.state, busy = now === "listening" || now === "speaking" || now === "thinking" || holding;
    host.dataset.state = holding ? "listening" : now;
    dog?.set(host.dataset.state);
    talk.querySelector("span").textContent = holding ? "Listening, release to send" : STATES[now];
    hush.hidden = now !== "speaking" && now !== "thinking";
    hold(busy);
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
    const live = client.listening || client.playing.size || levels.some((v) => v > 0.02);
    moving = live ? requestAnimationFrame(() => setTimeout(animate, 30)) : 0;
  }
  const move = () => (moving ||= requestAnimationFrame(animate));

  client.addEventListener("state", () => {
    draw();
    move();
  });
  client.addEventListener("microphone", move);
  client.addEventListener("heard", ({ detail }) => {
    if (pressed) say("me", detail.text); // typed words are there already
    pressed = 0;
    reply = null;
  });
  client.addEventListener("intent", ({ detail }) => respond(detail.name));
  client.addEventListener("answer", ({ detail }) => {
    if (reply === "page") return;
    if (reply) reply.textContent += ` ${detail.text}`;
    else reply = say("it", detail.text);
    log.scrollTop = log.scrollHeight;
  });
  client.addEventListener("error", ({ detail }) => say("it", ERRORS[detail.code] ?? ERRORS["turn-failed"]));

  async function ready() {
    await client.connect(status.sampleRate);
    client.send("language", { language: language() });
    client.send("facts", { text: factsFor(await state()) });
  }

  async function begin() {
    if (holding || talk.disabled) return;
    holding = true;
    pressed += 1;
    client.stop();
    draw();
    try {
      await ready();
      if (holding) await client.listen();
      if (!holding) client.rest();
    } catch (error) {
      holding = false;
      say("it", error.name === "NotAllowedError" ? "The microphone is blocked in this browser. Allow it in the site settings, or type your request." : "The microphone or the voice service did not answer. You can type your request.");
    }
    draw();
  }
  function end() {
    if (!holding) return;
    holding = false;
    client.rest();
    draw();
  }
  talk.addEventListener("pointerdown", (event) => {
    talk.setPointerCapture(event.pointerId);
    begin();
  });
  for (const over of ["pointerup", "pointercancel", "blur"]) talk.addEventListener(over, end);
  talk.addEventListener("keydown", (event) => {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    if (!event.repeat) begin();
  });
  talk.addEventListener("keyup", end);
  talk.addEventListener("contextmenu", (event) => event.preventDefault()); // a long press on a phone
  hush.onclick = () => client.stop();

  async function ask(text) {
    say("me", text);
    pressed = 0;
    if (status?.voice) {
      try {
        await ready();
        client.send("text", { text });
        return;
      } catch {
        /* the service stopped: answer without it */
      }
    }
    try {
      const name = (await loadRecogniser())(text);
      if (name) await respond(name);
      else say("it", "I can only answer fixed requests here, such as “Is my microphone working?” or “Find a nearby hospital”.");
    } catch (error) {
      say("it", error.message);
    }
  }
  $(".va-form").onsubmit = (event) => {
    event.preventDefault();
    const text = event.target.text.value.trim();
    if (!text) return;
    event.target.reset();
    ask(text);
  };
  $(".va-ideas").onclick = ({ target }) => {
    const idea = target.closest("[data-idea]");
    if (idea) ask(IDEAS[idea.dataset.idea]);
  };

  async function check() {
    status = await serviceStatus();
    const talks = Boolean(status.voice); // speech works even while the language model is missing
    talk.disabled = !talks;
    host.dataset.service = talks ? "on" : "off";
    $(".va-where").textContent = talks ? (status.ready ? "Running on this computer" : "Running on this computer, without the language model") : "Typed requests only";
    $(".va-problem").textContent = PROBLEMS[status.problem] ?? "";
    $(".va-problem").hidden = !status.problem;
    host.dispatchEvent(new CustomEvent("va-status", { detail: status, bubbles: true }));
    draw();
    paint();
    dog?.open();
    return status;
  }

  document.addEventListener("visibilitychange", () => document.hidden && quiet());
  addEventListener("pagehide", close);
  /** Ends the conversation; the dog waits, since a hidden page draws nothing. */
  function quiet() {
    holding = false;
    client.close();
    hold(false);
  }
  function close() {
    quiet();
    dog?.close();
  }
  return { check, close, ask, focus: () => (talk.disabled ? $("#va-text") : talk).focus() };
}
