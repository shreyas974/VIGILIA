/**
 * The pet speaks in a bubble, offers a tour once in a visit, and walks to the parts of the page that somebody needs
 * (tours.js). It never stands on "I need help" or "Call 112": the place of the bubble is worked out around them, and
 * where there is no room it stays away. The tour can be used with the keyboard, and Escape ends it.
 */

import { companion, petPicture } from "./pets.js";
import { language } from "../i18n.js";
import { mountFlipbook } from "./flipbook.js";
import { stillness } from "./graphics.js";
import { createTeller } from "./pet-lines.js";
import { busy } from "./pet-life.js";
import { EDGE, PLACES, TOURS, TOUR_KEY, WORDS, meets, offerFor, placeBeside } from "./tours.js";

const TOUR = TOUR_KEY, ASKED = "vigiliaTourAsked", QUIET = "vigiliaPetQuiet";
const CHATS = 3, CHAT_REST_MS = 40_000, READ_MS = 2600, PER_LETTER_MS = 55, OFFER_AFTER_MS = 2600;
const kept = (where, key, value) => {
  try {
    if (value === undefined) return globalThis[where].getItem(key);
    if (value === null) globalThis[where].removeItem(key);
    else globalThis[where].setItem(key, value);
  } catch {
    /* storage blocked: this page only */
  }
  return null;
};
const words = ([en, kn], fill = {}) => (language() === "kn" ? kn : en).replace(/\{(\w+)\}/g, (_, key) => fill[key]);

/* ---------- Where a bubble may stand ---------- */

/** What must stay free: every way to help that can be seen, and the bars. */
const MUST_STAY_FREE = '.danger, a[href^="tel:"], [role="alert"], .top, .nav, .tabs, .toast:not([hidden])';
const seen = (el) => {
  const box = el.getBoundingClientRect();
  return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== "hidden" ? box : null;
};
/** The bubble leaves these free as well, where there is a choice. */
const BETTER_FREE = ", h1, .hero-facts, .hero .btn";
const toKeep = (but = null, more = "") => [...document.querySelectorAll(MUST_STAY_FREE + more)].filter((el) => el !== but && !el.closest(".pet-says, .guide")).map(seen).filter(Boolean);
const EDGES = ({ left, top, right, bottom }) => ({ left, top, right, bottom });
const screenNow = () => ({ left: 0, top: 0, right: document.documentElement.clientWidth, bottom: innerHeight });

/** On a phone there is seldom room beside the pet: then above the bar at the bottom, in front of its feet, if that is free. */
function atTheFoot(size, highest = 0.4) {
  const view = screenNow(), left = (view.right - size.width) / 2, keep = toKeep();
  for (let top = view.bottom - size.height - EDGE; top > view.bottom * highest; top -= 8) {
    if (!keep.some((other) => meets({ left, top, right: left + size.width, bottom: top + size.height }, other))) return { left, top, side: "foot" };
  }
  return null;
}

/** Buttons and text of a bubble; every text comes in the language of the page, so i18n.js leaves it alone. */
function fill(bubble, text, buttons) {
  const line = Object.assign(document.createElement("p"), { textContent: text, tabIndex: -1 }), row = document.createElement("div");
  row.className = "says-actions";
  for (const { label, press, kind = "", href = null } of buttons) {
    const button = document.createElement(href ? "a" : "button");
    if (href) button.href = href;
    else button.type = "button";
    button.className = `${href ? "btn " : ""}sm ${kind}`.trim();
    button.textContent = label;
    if (press) button.addEventListener("click", press);
    row.append(button);
  }
  bubble.replaceChildren(line, ...(buttons.length ? [row] : []));
  return line;
}

/** @param perform plays { act, say } with the pet on the page · @param host the pet's place on the page */
export function mountGuide({ page, host, actor, pet, perform }) {
  const next = createTeller(), still = stillness();
  const bubble = document.createElement("div");
  bubble.className = "pet-says";
  bubble.hidden = true;
  bubble.setAttribute("translate", "no");
  document.body.append(bubble);
  let wanted = false, chats = 0, chatted = -CHAT_REST_MS / 2, shut = null, open = null, tour = null;

  /** Puts the bubble beside the pet; it hides where there is no room. */
  function place() {
    if (bubble.hidden) return;
    const box = host.getBoundingClientRect(), side = Math.min(box.width, box.height), centre = box.left + box.width / 2;
    // the figure itself, not the wide empty place around it
    const near = side > 200 ? { left: centre - side * 0.24, right: centre + side * 0.27, top: box.top + side * 0.1, bottom: box.bottom - side * 0.06 } : box;
    const size = { width: bubble.offsetWidth, height: bubble.offsetHeight }, there = near.bottom >= 80 && near.top <= innerHeight;
    const at = there ? placeBeside(near, size, screenNow(), toKeep(null, BETTER_FREE)) ?? placeBeside(near, size, screenNow(), toKeep()) ?? atTheFoot(size) : wanted ? atTheFoot(size, 0.09) : null;
    bubble.classList.toggle("no-room", !at);
    if (!at) return;
    bubble.dataset.side = at.side;
    bubble.style.transform = `translate(${Math.round(at.left)}px, ${Math.round(at.top)}px)`;
    bubble.style.setProperty("--tail", `${Math.max(24, Math.min(bubble.offsetWidth - 24, (near.left + near.right) / 2 - at.left))}px`);
  }
  let queued = 0;
  const later = () => (queued ||= requestAnimationFrame(() => {
    queued = 0;
    place();
    tour?.place(false);
  }));
  addEventListener("scroll", later, { passive: true });
  addEventListener("resize", later);

  function hush() {
    clearTimeout(shut);
    open = null;
    bubble.hidden = true;
  }
  function show(draw, { loud = false, ms = null, asks = false } = {}) {
    clearTimeout(shut);
    wanted = ms === 0; // somebody asked for it: it comes even when the pet is off the screen
    open = draw;
    bubble.hidden = false;
    bubble.classList.toggle("asks", asks);
    bubble.setAttribute("role", loud ? "status" : "note");
    const text = draw();
    place();
    if (ms !== 0) shut = setTimeout(hush, ms ?? READ_MS + text.textContent.length * PER_LETTER_MS);
  }
  addEventListener("vigilia:language", () => {
    if (open) open();
    tour?.draw();
    later();
  });
  bubble.addEventListener("keydown", ({ key }) => key === "Escape" && hush());

  /** A line of the pet: it answers a press, or it jokes by itself (with a way to stop that). */
  function say(kind) {
    const line = next(kind, pet());
    if (!line || document.body.dataset.touring || (busy() && kind === "joke" && !document.activeElement?.closest?.("[data-pet-do]"))) return;
    if (kind === "joke") [chats, chatted] = [chats + 1, performance.now()];
    show(() => fill(bubble, words(line), kind === "joke" ? [{ label: words(WORDS.hush), kind: "ghost", press: () => {
      kept("localStorage", QUIET, "1");
      say("hushed");
    } }] : []), { loud: kind !== "lonely" });
  }

  /** What the person needs decides the tour. Offered once in a visit, and whenever somebody asks for it. */
  async function offer({ asked = false } = {}) {
    if (tour) return;
    kept("sessionStorage", ASKED, "1");
    let known = null;
    if (page !== "front") {
      const { readings } = await import("../environment/readings.js"), list = readings.now.contacts;
      known = list ? { accepted: list.filter((c) => c.accepted).length } : null;
    }
    const { name } = companion();
    show(() => fill(bubble, name ? words(WORDS.helloNamed, { name }) : words(WORDS.hello), [
      ...offerFor(page, known).filter((_, i) => asked || innerWidth > 760 || i < 2).map((id, i) => ({ label: words(TOURS[id].name), kind: i ? "" : "primary", press: () => start(id) })),
      { label: words(WORDS.no), kind: "ghost", press: async () => {
        hush();
        await perform({ act: "cry", say: "declined" });
        perform({ act: "laugh", say: "joking" });
      } },
    ]), { loud: true, asks: true, ms: asked ? 0 : 20_000 });
    if (bubble.classList.contains("no-room")) { // it asks again when there is room
      hush();
      kept("sessionStorage", ASKED, null);
      return;
    }
    actor()?.act("wave");
    if (asked) bubble.querySelector("button")?.focus();
  }

  /* ---------- The tour ---------- */

  function start(id, at = 0) {
    hush();
    kept("sessionStorage", TOUR, JSON.stringify({ id, at }));
    walk();
  }
  function walk() {
    const saved = (() => {
      try {
        return JSON.parse(kept("sessionStorage", TOUR) ?? "null");
      } catch {
        return null;
      }
    })();
    const stops = TOURS[saved?.id]?.stops, stop = stops?.[saved.at];
    if (!stop) return leave();
    if (stop.page !== page) return void location.assign(PLACES[stop.page]);
    tour ??= createTour({ host, still, leave, go: (at) => start(tour.id, at) });
    tour.show(saved.id, saved.at);
  }
  function leave() {
    kept("sessionStorage", TOUR, null);
    if (!tour) return;
    tour.close();
    tour = null;
    document.dispatchEvent(new CustomEvent("vigilia:tour-over"));
    perform({ act: "jump" });
  }
  addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !tour || document.querySelector("dialog[open]")) return;
    leave();
  });

  if (kept("sessionStorage", TOUR)) setTimeout(walk, 350);
  else if (!kept("sessionStorage", ASKED)) (function wait(tries) {
    setTimeout(() => {
      const box = host.getBoundingClientRect();
      if (tour || !bubble.hidden || kept("sessionStorage", ASKED)) return;
      if (busy() || document.hidden || !actor() || box.bottom < 120 || box.top > innerHeight - 80) return void (tries && wait(tries - 1));
      offer().then(() => tries && wait(tries - 1));
    }, OFFER_AFTER_MS);
  })(20);

  return {
    say, offer, hush, start,
    /** "Next" and "stop" said aloud. */
    next: () => tour && start(tour.id, Math.min(tour.at + 1, TOURS[tour.id].stops.length - 1)),
    leave,
    chatty: () => kept("localStorage", QUIET, null),
    /** May it tell a joke by itself now? Seldom, and never again once somebody had enough. */
    mayChat: () => !tour && bubble.hidden && chats < CHATS && performance.now() - chatted > CHAT_REST_MS && !kept("localStorage", QUIET),
  };
}

/** The pet on its way over the page, with what it says about each stop. */
function createTour({ host, still, leave, go }) {
  const guide = document.createElement("section"), figure = document.createElement("div"), says = document.createElement("div");
  guide.className = "guide";
  guide.setAttribute("role", "dialog");
  guide.setAttribute("translate", "no");
  figure.className = "guide-pet";
  figure.setAttribute("aria-hidden", "true");
  says.className = "guide-says";
  const { pet, collar } = companion();
  figure.innerHTML = petPicture(pet, { collar });
  guide.append(figure, says);
  document.body.append(guide);
  document.body.dataset.touring = "true";
  const film = mountFlipbook(figure);
  let id = null, at = 0, target = null, last = null, moving = null, round = 0;
  const from = host.getBoundingClientRect();
  last = from.width && from.top < innerHeight && from.bottom > 0 ? { left: from.left + from.width / 2 - 60, top: from.bottom - 150 } : { left: -160, top: innerHeight * 0.6 };

  const stopNow = () => TOURS[id].stops[at];
  /** The part to show: the first that is there and can be seen. */
  const find = () => stopNow().at.split(", ").flatMap((one) => [...document.querySelectorAll(one)]).find((el) => seen(el)) ?? null;
  function draw() {
    const { stops, name } = TOURS[id], stop = stops[at], end = at === stops.length - 1;
    guide.setAttribute("aria-label", words(WORDS.label));
    const line = fill(says, words(stop.say), [
      ...(at ? [{ label: words(WORDS.back), press: () => go(at - 1) }] : []),
      ...(stop.go ? [{ label: words([stop.go[1], stop.go[2]]), kind: "primary", href: stop.go[0], press: leave }] : []),
      end ? { label: words(WORDS.done), kind: stop.go ? "" : "primary", press: leave } : { label: words(WORDS.next), kind: "primary", press: () => go(at + 1) },
      ...(end ? [] : [{ label: words(WORDS.stop), kind: "ghost", press: leave }]),
    ]);
    line.dataset.count = `${words(name)} · ${words(WORDS.of, { n: at + 1, all: stops.length })}`;
    return line;
  }
  /** Works out where to stand; `walks` lets the pet hop there, otherwise it is simply there (scrolling). */
  async function place(walks) {
    if (!id || (moving && !walks)) return;
    const view = screenNow(), size = { width: guide.offsetWidth, height: guide.offsetHeight }, box = target?.isConnected ? target.getBoundingClientRect() : null, keep = toKeep(target);
    const bar = box && target.closest(".top")?.getBoundingClientRect(); // a button in the bar: stand under the bar
    const near = bar ? { ...EDGES(box), bottom: bar.bottom } : box && { left: Math.max(EDGE, box.left), right: Math.min(view.right - EDGE, box.right), top: Math.max(76, box.top), bottom: Math.min(view.bottom - 24, box.bottom) };
    const clear = (spot) => !keep.some((other) => meets({ ...spot, right: spot.left + size.width, bottom: spot.top + size.height }, other));
    const spots = [[view.right - size.width - 24, view.bottom - size.height - 24], [24, view.bottom - size.height - 24], [(view.right - size.width) / 2, view.bottom - size.height - 108], [view.right - size.width - 24, 96]].map(([left, top]) => ({ left: Math.max(EDGE, left), top: Math.max(EDGE, top) }));
    const spot = (near && near.bottom > near.top && placeBeside(near, size, view, keep)) || spots.find(clear) || atTheFoot(size) || last;
    const to = { left: spot.left, top: spot.top }, put = ({ left, top }) => `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    if (!walks || still.matches) {
      guide.style.transform = put((last = to));
      return;
    }
    const mine = (round += 1), way = Math.hypot(to.left - last.left, to.top - last.top), hops = Math.max(2, Math.min(6, Math.round(way / 170))), start = last;
    last = to;
    figure.classList.toggle("left", to.left < start.left - 20);
    guide.classList.add("walking");
    film.act("hop", { round: true });
    const frames = Array.from({ length: hops * 4 + 1 }, (_, i) => {
      const k = i / (hops * 4), ease = k * k * (3 - 2 * k);
      return { transform: put({ left: start.left + (to.left - start.left) * ease, top: start.top + (to.top - start.top) * ease - Math.abs(Math.sin(k * hops * Math.PI)) * 34 }) };
    });
    moving?.cancel();
    moving = guide.animate(frames, { duration: Math.max(520, hops * 260), easing: "linear" });
    guide.style.transform = put(to);
    await moving.finished.catch(() => {});
    if (mine !== round) return;
    moving = null;
    figure.classList.remove("left");
    guide.classList.remove("walking");
    film.act(TOURS[id].stops.length - 1 === at ? "dance" : "point");
    place(false); // the page may have scrolled meanwhile
  }
  return {
    get id() {
      return id;
    },
    get at() {
      return at;
    },
    place, draw: () => id && draw(),
    async show(newId, newAt) {
      [id, at] = [newId, newAt];
      target?.classList.remove("shown-by-pet");
      for (let i = 0; i < 20 && !(target = find()); i++) await new Promise((go) => setTimeout(go, 100)); // lists come from the account
      if (target) {
        target.classList.add("shown-by-pet");
        const box = target.getBoundingClientRect(), phone = innerWidth < 761, fits = box.height < innerHeight * 0.5;
        if (!target.closest(".top")) scrollTo({ top: scrollY + box.top - (phone || !fits ? 96 : Math.max(96, (innerHeight - box.height) / 2 - 90)), behavior: still.matches ? "instant" : "smooth" });
        if (!still.matches) await new Promise((go) => setTimeout(go, 420));
      }
      const line = draw();
      document.dispatchEvent(new CustomEvent("vigilia:tour-line", { detail: { text: words(stopNow().say) } })); // a tour asked for aloud is told aloud
      await place(true);
      line.isConnected && line.focus({ preventScroll: true });
    },
    close() {
      round += 1;
      target?.classList.remove("shown-by-pet");
      film.destroy();
      guide.remove();
      delete document.body.dataset.touring;
    },
  };
}
