/**
 * What makes the companion a pet and not a picture: it plays by itself, and answers what a person does. Pressing its
 * nose makes it sneeze, its belly tickles, a quick hand startles it, too much poking ends in tears. All of it is play.
 * It stops at once when the assistant does something, says nothing while somebody asked for help, types or reads a
 * message, and is never on the pages of a journey or in Help (see shell.js).
 * The first half has no page in it, so the tests can run every reaction.
 */

import { stillness } from "./graphics.js";

/** What each pet does when nobody asks for anything (three/acts.js). */
export const PLAYS = Object.freeze({
  dog: ["look", "tilt", "spin", "butterfly", "shake", "yawn", "peek", "jump"],
  cat: ["groom", "look", "bat", "yawn", "butterfly", "tilt", "peek", "faint"],
  rabbit: ["thump", "look", "jump", "tilt", "butterfly", "shake", "peek", "dance"],
  parrot: ["bob", "flap", "look", "dance", "tilt", "peek", "laugh"],
  owl: ["round", "look", "flap", "tilt", "yawn", "butterfly", "peek"],
});
const STARTLED = { cat: "bat", rabbit: "thump" };
/** Tricks on request, one after the other. */
export const TRICKS = Object.freeze({
  dog: ["spin", "faint", "jump", "dance"], cat: ["faint", "groom", "bat", "dance"], rabbit: ["dance", "jump", "faint", "thump"], parrot: ["flap", "dance", "bob", "spin"], owl: ["round", "flap", "dance", "faint"],
});
export const MANY = 5, TOO_MANY = 9, POKES_MS = 3200, RUSH_REST_MS = 9000, LONELY_MS = 24_000;

/** Which part of the figure was pressed, from the place in its square picture (0 to 1 each way). */
export function partAt(x, y) {
  if (Math.abs(x - 0.5) < 0.085 && Math.abs(y - 0.37) < 0.07) return "nose";
  if (y > 0.54) return "belly";
  return y < 0.24 ? "ears" : "head";
}
export const createMemory = () => ({ pokes: [], rushed: -RUSH_REST_MS, told: 0, noses: 0, last: null, lonely: false });

/** The next thing to play, never the same twice in a row. */
export function nextPlay(pet, memory, random = Math.random) {
  const list = (PLAYS[pet] ?? PLAYS.dog).filter((name) => name !== memory.last);
  return (memory.last = list[Math.floor(random() * list.length)]);
}

/**
 * What the pet does about an event: { act, say } with `say` a kind of line (pet-lines.js), or null for nothing.
 * `memory` keeps what it has to remember, such as how often it was poked.
 */
export function react(event, memory, pet, now = 0) {
  switch (event.type) {
    case "press": {
      memory.pokes = [...memory.pokes.filter((at) => now - at < POKES_MS), now];
      memory.lonely = false;
      if (memory.pokes.length >= TOO_MANY) {
        memory.pokes = [];
        return { act: "cry", say: "enough" };
      }
      if (memory.pokes.length === MANY) return { act: "dizzy", say: "dizzy" };
      if (event.part === "nose") return { act: "sneeze", say: (memory.noses += 1) % 3 === 1 ? "nose" : null };
      if (event.part === "belly") return { act: "giggle", say: memory.pokes.length === 1 ? "tickle" : null };
      if (event.part === "ears") return { act: "tilt", say: memory.pokes.length === 1 ? "ears" : null };
      return { act: "tilt", say: "joke" };
    }
    case "rush":
      if (now - memory.rushed < RUSH_REST_MS) return null;
      memory.rushed = now;
      return { act: STARTLED[pet] ?? "startled", say: null };
    case "back": return { act: "wave", say: "back" };
    case "lonely":
      if (memory.lonely) return null;
      memory.lonely = true;
      return { act: "sad", say: "lonely" };
    case "good": return { act: "dance", say: null };
    case "bad": return { act: "sad", say: null };
    case "dressed": return { act: "jump", say: null };
    case "night": return { act: "yawn", say: null };
    case "day": return { act: "startled", say: null };
    default: return null;
  }
}

/* ---------- On the page ---------- */

/** Something on the page matters more than play: help was asked for, a window is open, or somebody is typing. */
export const busy = () => Boolean(document.querySelector('dialog[open], .drawer:not([hidden]), .inbox-banner, .inbox-panel:not([hidden]), .error-bar, .voice-strip:not([data-state="off"], [data-state="ready"])')) || Boolean(document.activeElement?.matches?.("input, textarea, select"));

/**
 * Brings the pet in `host` to life. `actor()` is the live figure (three/companion.js) or the moving pictures
 * (flipbook.js), or null while neither is there. `page` is the page's name for the tour (tours.js).
 * @param square the part of `host` with the figure's own square picture, if `host` is wider
 */
export function enliven({ host, actor, pet, page, pressable = true }) {
  const memory = createMemory(), still = stillness();
  let doing = "idle", active = performance.now(), nextAt = active + 3500, left = 0, guide = null, seen = null;
  const free = () => doing === "idle" && !document.hidden && !document.body.dataset.touring;
  import("./guide.js").then(({ mountGuide }) => (guide = mountGuide({ page, host, actor, pet, perform }))).catch(() => {}); // without it the pet only plays

  /** Plays one scene, says its line, and laughs about its own joke. */
  async function perform({ act, say } = {}) {
    if (!free() || !(act || say)) return;
    nextAt = performance.now() + 9000 + Math.random() * 6000;
    if (say) guide?.say(say);
    if (act) document.dispatchEvent(new CustomEvent("vigilia:pet-act", { detail: { act } }));
    const finished = act ? await actor()?.act(act) : false;
    if (finished && say === "joke" && free()) await actor()?.act("laugh");
    if (finished && say === "enough" && free()) {
      guide?.say("joking");
      await actor()?.act("laugh");
    }
  }
  const tell = (event) => perform(react(event, memory, pet(), performance.now()) ?? { act: null });

  document.addEventListener("vigilia:assistant-state", ({ detail }) => {
    doing = ["listening", "thinking", "speaking"].includes(detail?.state) ? detail.state : "idle";
    if (doing !== "idle") guide?.hush();
  });
  if (pressable) host.addEventListener("click", ({ clientX, clientY }) => {
    const box = host.getBoundingClientRect(), side = Math.min(box.width, box.height);
    tell({ type: "press", part: clientX || clientY ? partAt((clientX - box.left - (box.width - side) / 2) / side, (clientY - box.top) / box.height) : "head" });
  });
  addEventListener("pointermove", ({ clientX: x, clientY: y, timeStamp, pointerType }) => {
    active = performance.now();
    memory.lonely = false;
    if (pointerType === "touch") return;
    const speed = seen ? Math.hypot(x - seen.x, y - seen.y) / Math.max(1, timeStamp - seen.at) : 0, box = host.getBoundingClientRect();
    seen = { x, y, at: timeStamp };
    if (speed > 5 && x > box.left - 80 && x < box.right + 80 && y > box.top - 80 && y < box.bottom + 80) tell({ type: "rush" });
  }, { passive: true });
  let scrolled = scrollY;
  addEventListener("scroll", () => {
    active = performance.now();
    actor()?.gust?.((scrollY - scrolled) / 90);
    scrolled = scrollY;
  }, { passive: true });
  addEventListener("keydown", ({ target }) => {
    active = performance.now();
    if (!target.matches?.("input, textarea")) return;
    const a = target.getBoundingClientRect(), b = host.getBoundingClientRect(); // it watches what is typed
    actor()?.glance?.(Math.max(-1, Math.min(1, (a.left + a.width / 2 - b.left - b.width / 2) / 400)), a.top > b.top + b.height / 2 ? -0.8 : 0.4);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) left = performance.now();
    else {
      if (left && performance.now() - left > 15_000 && !busy()) setTimeout(() => tell({ type: "back" }), 500);
      active = performance.now();
    }
  });
  addEventListener("vigilia:toast", ({ detail }) => tell({ type: detail?.kind === "error" ? "bad" : "good" }));
  addEventListener("vigilia:pet", () => setTimeout(() => tell({ type: "dressed" }), 700)); // the new figure is there by then
  addEventListener("vigilia:theme", ({ detail }) => setTimeout(() => tell({ type: detail === "dark" ? "night" : "day" }), 500));
  setInterval(() => {
    const now = performance.now();
    if (!free() || !actor() || still.matches) return;
    if (now - active > LONELY_MS && !memory.lonely) return void tell({ type: "lonely" });
    if (now < nextAt || now - active > LONELY_MS) return;
    const chat = !busy() && guide?.mayChat();
    perform({ act: nextPlay(pet(), memory), say: chat ? "joke" : null });
  }, 1000);

  let trick = 0;
  document.addEventListener("vigilia:pet-do", (event) => { // asked for in words (../assistant/tools.js)
    const { what, value } = event.detail, list = TRICKS[pet()] ?? TRICKS.dog;
    if (what === "tour" && !guide) return;
    event.preventDefault();
    if (what === "joke") perform({ act: "laugh", say: null });
    if (what === "trick") perform({ act: list[trick++ % list.length], say: null });
    if (what === "tour") value === "stop" ? guide.leave() : value === "next" ? guide.next() : guide.start(value);
  });
  document.addEventListener("click", ({ target }) => {
    const wanted = target.closest?.("[data-pet-do]")?.dataset.petDo, list = TRICKS[pet()] ?? TRICKS.dog;
    if (wanted === "joke") guide?.chatty();
    if (wanted === "joke") perform({ act: "tilt", say: "joke" });
    if (wanted === "trick") perform({ act: list[trick++ % list.length], say: null });
    if (wanted === "tour") guide?.offer({ asked: true });
  });
}
