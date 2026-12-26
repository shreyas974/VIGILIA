/**
 * Leads along the stops of the overview: forwards, backwards, from the list, or by itself while the
 * companion tells about each stop. The stops are ordinary sections of the page and can simply be
 * scrolled through; this is a shorter way to them. Nothing moves or speaks until somebody asks for it,
 * and it gives way as soon as somebody scrolls, types or talks.
 */
import { createSpeaker, localeFor } from "../guide/speech.js";
import { glyph } from "../guide/icons.js";
import { t } from "../i18n.js";
import { between } from "../three/follow.js";
import { motionAllowed } from "../three/quality.js";
import { icon } from "./shell.js";

const SEEN = "vigiliaToured", QUIET = "vigiliaTourQuiet";
/** Milliseconds to look around, and to read one word, on a device without a voice of its own. */
const LOOK = 1400, WORD = 330;
/** Milliseconds the page takes from one stop to the next, for each further one, and at most. */
const GLIDE = 1800, FURTHER = 200, LONGEST = 3000;
const BETWEEN = 800;
const SCROLL_KEYS = new Set(["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " "]);
const SAID = {
  en: (at, all, name) => `Stop ${at} of ${all}: ${name}`,
  kn: (at, all, name) => `${all} ನಿಲ್ದಾಣಗಳಲ್ಲಿ ${at}: ${name}`,
};
const lang = () => (document.documentElement.lang === "kn" ? "kn" : "en");
const ease = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2);

function kept(key) {
  try {
    return localStorage.getItem(key) === "yes";
  } catch {
    return false; // storage blocked: as on the first visit
  }
}
function keep(key, on) {
  try {
    if (on) localStorage.setItem(key, "yes");
    else localStorage.removeItem(key);
  } catch {
    /* storage blocked: this page only */
  }
}
/** Whether somebody has already been to the end of the street on this device. */
export const toured = () => kept(SEEN);

/** Milliseconds it takes to read a text. */
export const readingTime = (text) => LOOK + WORD * text.split(/\s+/).filter(Boolean).length;

/** What the companion says at a stop: its title, then its words, as they stand on the card. */
export function spoken(parts) {
  return parts.map((text) => text.replace(/\s+/g, " ").trim()).filter(Boolean).map((text) => (/[.!?]$/.test(text) ? text : `${text}.`)).join(" ");
}

/**
 * @param main the element with the sections (`.stop[data-stop]`) and the controls (`.way-controls`)
 * @param entered(place) another stop is being read · lips(shapes) the companion's mouth while it speaks aloud
 *   (companion/visemes.js), or null · playing(on) the tour has started or stopped
 * @param lead(place) the page goes to a stop, and the street may take its own time for that; null when somebody
 *   goes their own way instead
 */
export function mountTour(main, { entered, lips, playing: changed, lead } = {}) {
  const stops = [...main.querySelectorAll(".stop")].map((el) => ({ el, place: el.dataset.stop, card: el.querySelector(".deck"), title: el.querySelector("h1, h2") }));
  const controls = main.querySelector(".way-controls"), $ = (selector) => controls.querySelector(selector);
  const list = $(".way-list"), links = [...list.querySelectorAll("a")], where = $(".way-where"), voice = $(".way-voice"), said = $("#way-said");
  const last = stops.length - 1;
  let index = -1, queued = 0, playing = false, turn = 0, gliding = 0, under = false, rest = 0, telling = null, quiet = kept(QUIET), speaker = null;

  // ---- where the page is
  const tops = () => stops.map(({ el }) => el.getBoundingClientRect().top / (innerHeight || 1));
  function look() {
    queued = 0;
    const next = between(tops(), true).active;
    if (next === index) return;
    index = next;
    if (index === last) keep(SEEN, true);
    draw();
    entered?.(stops[index].place);
  }
  const later = () => {
    if (!under && Math.abs(scrollY - rest) > 2) lead?.(null);
    queued ||= requestAnimationFrame(look);
  };

  // ---- the bar
  function draw() {
    const at = Math.max(0, index), name = links[at].textContent.trim();
    $(".way-count").textContent = `${at + 1} / ${stops.length}`;
    $(".way-name").textContent = name;
    $(".way-line").style.setProperty("--share", (at / last).toFixed(3));
    $(".way-back").setAttribute("aria-disabled", String(at === 0));
    $(".way-next").setAttribute("aria-disabled", String(at === last));
    links.forEach((link, i) => (i === at ? link.setAttribute("aria-current", "step") : link.removeAttribute("aria-current")));
    for (const button of main.querySelectorAll("[data-tour-play]")) {
      const words = playing ? "Pause" : "Show me around", label = button.querySelector(".label");
      button.querySelector("[data-icon]").innerHTML = icon(playing ? "pause" : "play");
      button.classList.toggle("is-playing", playing);
      if (label) label.textContent = t(words);
      else button.title = t(words);
      button.setAttribute("aria-label", t(words));
    }
    voice.innerHTML = glyph(quiet ? "quiet" : "speaker");
    voice.setAttribute("aria-pressed", String(!quiet));
  }
  const say = (at) => {
    said.textContent = SAID[lang()](at + 1, stops.length, links[at].textContent.trim());
  };
  function show(open) {
    if (list.hidden === !open) return;
    list.hidden = !open;
    where.setAttribute("aria-expanded", String(open));
    if (open) (list.querySelector("[aria-current]") ?? links[0]).focus({ preventScroll: true });
  }

  // ---- from stop to stop
  /** Scrolls there; false when somebody took over on the way. */
  function glide(at) {
    const mine = (gliding += 1), from = scrollY, way = stops[at].el.getBoundingClientRect().top, { place } = stops[at];
    const jump = () => scrollTo({ top: from + way, behavior: "instant" });
    if (!motionAllowed() || document.hidden || Math.abs(way) < 4) {
      jump();
      look();
      return Promise.resolve(true);
    }
    const ms = Math.min(LONGEST, GLIDE + FURTHER * (Math.abs(at - index) - 1)), start = performance.now();
    main.classList.toggle("is-passing", Math.abs(at - index) > 1); // the cards in between only flicker: the street is what there is to see
    under = true;
    lead?.(place);
    return new Promise((done) => {
      const end = (whole) => {
        main.classList.remove("is-passing");
        done(whole);
      };
      const step = (now) => {
        if (mine !== gliding) return end(false);
        const x = Math.min(1, Math.max(0, (now - start) / ms));
        scrollTo({ top: from + way * ease(x), behavior: "instant" });
        if (x < 1) return requestAnimationFrame(step);
        look();
        under = false;
        rest = scrollY;
        end(true);
      };
      requestAnimationFrame(step);
    });
  }
  async function go(at, { focus = false } = {}) {
    if (at < 0 || at > last) return;
    const on = playing;
    stop();
    show(false);
    say(at);
    if (!(await glide(at))) return;
    if (focus) stops[at].title.focus({ preventScroll: true });
    if (on) play();
  }

  // ---- by itself
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));
  /** The companion tells about a stop; false when it was interrupted. */
  function tell({ title, el }) {
    const text = spoken([title, ...el.querySelectorAll("[data-say]")].map((node) => node.textContent)), ms = readingTime(text);
    return new Promise((done) => {
      let timer = 0;
      const wait = (time) => {
        clearTimeout(timer);
        timer = setTimeout(() => telling?.end(true), time);
      };
      telling = {
        /** Goes on without the voice, at the pace of reading. */
        silent: () => {
          speaker?.stop();
          wait(ms);
        },
        end(whole) {
          clearTimeout(timer);
          telling = null;
          speaker?.stop();
          lips?.(null);
          done(whole);
        },
      };
      if (quiet) return wait(ms);
      speaker = createSpeaker(window, localeFor(lang()), { onMouth: lips, onSpeaking: (on) => on || quiet || telling?.end(true) });
      wait(speaker.canSpeak(text) && speaker.speak(text) ? ms * 3 + 4000 : ms); // a voice that never says it has finished
    });
  }
  async function play() {
    if (playing) return;
    const mine = (turn += 1);
    playing = true;
    document.body.dataset.touring = "";
    draw();
    changed?.(true);
    if (index === last) await glide(0); // from the door back to the start
    while (mine === turn) {
      if (!(await tell(stops[index])) || mine !== turn || index === last) break;
      await pause(BETWEEN);
      if (mine !== turn || !(await glide(index + 1)) || mine !== turn) break;
      say(index);
    }
    if (mine === turn) stop();
  }
  function stop() {
    gliding += 1;
    under = false;
    lead?.(null);
    if (!playing) return;
    turn += 1;
    playing = false;
    delete document.body.dataset.touring;
    telling?.end(false);
    draw();
    changed?.(false);
  }

  // ---- somebody does something
  main.addEventListener("click", (event) => {
    const button = event.target.closest("a, button");
    if (!button) return;
    if (button.matches("[data-tour-play]")) {
      show(false);
      if (playing) stop();
      else play();
    } else if (button.matches("[data-tour-to]")) {
      event.preventDefault();
      go(stops.findIndex(({ place }) => place === button.dataset.tourTo), { focus: true });
    } else if (links.includes(button)) {
      event.preventDefault();
      go(links.indexOf(button), { focus: true });
    }
  });
  $(".way-back").onclick = () => go(index - 1);
  $(".way-next").onclick = () => go(index + 1);
  where.onclick = () => show(list.hidden);
  voice.onclick = () => {
    quiet = !quiet;
    keep(QUIET, quiet);
    if (quiet) telling?.silent();
    draw();
  };
  list.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    show(false);
    where.focus();
  });
  document.addEventListener("pointerdown", (event) => {
    if (!list.hidden && !list.contains(event.target) && !where.contains(event.target)) show(false);
  });
  for (const type of ["wheel", "touchmove"]) addEventListener(type, stop, { passive: true });
  addEventListener("keydown", (event) => SCROLL_KEYS.has(event.key) && !event.target.closest?.(".way-controls, button, a") && stop());
  main.addEventListener("focusin", (event) => event.target.matches("input, textarea, select") && stop());
  document.addEventListener("vigilia:guide-state", ({ detail }) => (detail.phase === "listening" || detail.speaking) && stop());
  document.addEventListener("visibilitychange", () => document.hidden && stop());
  addEventListener("pagehide", stop);
  addEventListener("scroll", later, { passive: true });
  addEventListener("resize", later);
  addEventListener("vigilia:language", () => {
    stop();
    draw();
    hear();
  });
  /** The switch for the voice stands there only where this device has one for the language. */
  const hear = () => {
    voice.hidden = !createSpeaker(window, localeFor(lang())).canSpeak("…");
    voice.setAttribute("aria-label", t("Read aloud"));
    voice.title = t("Read aloud");
  };
  globalThis.speechSynthesis?.addEventListener?.("voiceschanged", hear);
  hear();
  draw();
  look();

  return {
    stops,
    get place() {
      return stops[Math.max(0, index)].place;
    },
    get playing() {
      return playing;
    },
    /** To a stop, by its name. */
    go: (place) => go(stops.findIndex((s) => s.place === place)),
    stop,
  };
}
