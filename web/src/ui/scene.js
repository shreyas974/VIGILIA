/**
 * The street behind a page: a still picture at once, then the real scene if this device can draw it.
 * Also the small controls every moving page needs: pause, time of day, graphics level and, only when the
 * visitor asks for it, live weather. Loads three.js after everything else on the page has been drawn.
 */
import { at, skyPhase, sunAt, sunTimes } from "../environment/sun.js";
import { GRAPH } from "../three/graph.js";
import { LEVELS, graphicsChoice, motionPaused, setGraphics, setMotionPaused } from "../three/quality.js";
import { t } from "../i18n.js";
import { theme } from "./theme.js";

const KEY = "vigiliaSkyTime";
const HOUR = 3600000;
/** The times of day a visitor can pick, and when they are today. transitions.js knows the sky of each. */
export const TIMES = Object.freeze({
  now: (now) => now,
  morning: (now) => new Date(+sunTimes(now).sunrise + 0.55 * HOUR),
  noon: (now) => at(now, 12.4),
  evening: (now) => new Date(+sunTimes(now).sunset - 0.25 * HOUR),
  night: (now) => new Date(+sunTimes(now).sunset + 2.6 * HOUR),
});

let picked;
function choice() {
  if (picked === undefined) {
    try {
      picked = sessionStorage.getItem(KEY);
    } catch {
      picked = null;
    }
  }
  return picked in TIMES ? picked : null;
}

function pick(time) {
  picked = time;
  try {
    sessionStorage.setItem(KEY, time);
  } catch {
    /* storage blocked: this page only */
  }
}

/** The moment the scene shows: the one picked, or now; with the dark theme by day, tonight. */
const pickedTime = (now = new Date()) => choice() ?? (theme() === "dark" && skyPhase(sunAt(now).altitude) !== "night" ? "night" : "now");
export const sceneTime = (now = new Date()) => TIMES[pickedTime(now)](now);

const PAUSE = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M9 6v12M15 6v12"/></svg>';
const PLAY = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z"/></svg>';
const VIEW = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>';
const TIME_NAMES = { now: "Now", morning: "Morning", noon: "Noon", evening: "Evening", night: "Night" };
const LEVEL_NAMES = { auto: "Automatic", off: "Off (still picture)", low: "Low", medium: "Medium", high: "High", ultra: "Ultra" };

const TALK = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 1 0 14 0M12 18v4m-3 0h6"/></svg>';

/** Fetches a scene's modules and large files side by side, instead of one import after another. */
function warm(name, files = []) {
  const add = (rel, href, as) => {
    if (document.head.querySelector(`link[href="${href}"]`)) return;
    const link = Object.assign(document.createElement("link"), { rel, href });
    if (as) Object.assign(link, { as, crossOrigin: "anonymous" });
    document.head.append(link);
  };
  for (const url of GRAPH[name] ?? []) add("modulepreload", url);
  for (const { url } of files) add("preload", url, "fetch");
}

/**
 * @param host the `.scene` element · name of the scene in three/ and its large files, to fetch them early ·
 *   open(host, options) loads and starts the scene for this page; it gets
 *   { when, weather, onReady, onLost, most } and returns an object with dispose() and set({ when, weather })
 * @param opened called with that object each time the scene has started · closed called when it has stopped
 * @param weather offer live weather in the controls · talk where the companion is on this page ("#guide")
 * @param real the scene always shows the present hour, and the page itself brings it the weather
 */
export function mountScene(host, { name, files, open, opened, closed, weather = false, talk = null, real = false } = {}) {
  let scene = null, opening = false, held = false, tries = 0, live = null, most;
  const root = document.documentElement;
  const moment = () => (real ? new Date() : sceneTime());
  const sky = () => {
    root.dataset.sky = skyPhase(sunAt(moment()).altitude);
  };
  sky();

  async function start() {
    if (scene || opening || held || graphicsChoice() === "off" || document.hidden) return;
    opening = true;
    warm(name, files?.());
    try {
      const next = await open(host, {
        when: moment(),
        weather: live,
        most,
        onReady(world) {
          host.classList.add("is-live");
          root.dataset.glass = ["high", "ultra"].includes(world?.stage?.level) ? "on" : "off";
        },
        onLost(why) {
          close();
          tries += 1;
          if (tries < 4) setTimeout(start, why === "slower" ? 60 : 1500); // again, lighter or after the graphics driver recovered
        },
      });
      if (next && opening) {
        scene = next;
        opened?.(scene);
      } else next?.dispose(); // the page was left, or 3D switched off, while it was loading
      if (!next) host.classList.add("is-still");
    } catch (error) {
      host.classList.add("is-still"); // the still picture stays: nothing on the page depends on the scene
      console.warn("The 3D scene did not start:", error?.message ?? error);
    }
    opening = false;
  }
  function close() {
    opening = false;
    host.classList.remove("is-live");
    if (!scene) return;
    scene.dispose();
    scene = null;
    closed?.();
  }
  const refresh = () => {
    sky();
    scene?.set?.(real ? { when: moment() } : { when: moment(), weather: live });
  };

  // ---- controls
  const tools = document.createElement("div");
  tools.className = "scene-tools";
  tools.innerHTML = `${talk ? `<a href="${talk}" data-talk-link>${TALK}</a>` : ""}<button type="button" data-motion="icon"></button>
   <button type="button" data-view-menu aria-expanded="false" aria-controls="scene-menu">${VIEW}</button>
   <form class="scene-menu" id="scene-menu" hidden>
    ${real ? "" : `<fieldset><legend>Time of day</legend><div class="scene-choices">${Object.entries(TIME_NAMES).map(([id, name]) => `<label><input type="radio" name="time" value="${id}"><span>${name}</span></label>`).join("")}</div></fieldset>`}
    <label class="scene-level"><span>3D graphics</span><select name="level">${LEVELS.map((id) => `<option value="${id}">${LEVEL_NAMES[id]}</option>`).join("")}</select></label>
    <button type="button" class="scene-still" data-motion="words"></button>
    ${weather ? '<div class="scene-weather"><button type="button" class="sm" data-weather>Show today’s weather in Bengaluru</button><p class="small" data-weather-note>Asks Open-Meteo for the city’s weather. Your location is not sent.</p></div>' : ""}
    <p class="small">${real ? "This street is a model, not a real place. Its light and sky follow the hour and the weather readings on the overview." : "This street is a model, not a real place. Its light follows the real sun over Bengaluru."}</p>
   </form>`;
  const motions = tools.querySelectorAll("[data-motion]"), menuButton = tools.querySelector("[data-view-menu]"), menu = tools.querySelector(".scene-menu");
  function labels() {
    const paused = motionPaused();
    for (const motion of motions) {
      const words = t(paused ? "Play motion" : "Pause motion");
      motion.innerHTML = paused ? PLAY : PAUSE;
      motion.hidden = graphicsChoice() === "off" || matchMedia("(prefers-reduced-motion: reduce)").matches; // already still
      if (motion.dataset.motion === "words") motion.append(words);
      else motion.title = words;
      motion.setAttribute("aria-label", words);
    }
    const talkLink = tools.querySelector("[data-talk-link]");
    if (talkLink) {
      talkLink.setAttribute("aria-label", t("Talk to the companion"));
      talkLink.title = talkLink.getAttribute("aria-label");
    }
    menuButton.setAttribute("aria-label", t("Scene settings"));
    menuButton.title = menuButton.getAttribute("aria-label");
    if (!real) menu.elements.time.value = pickedTime();
    menu.elements.level.value = graphicsChoice();
  }
  for (const motion of motions) motion.onclick = () => {
    setMotionPaused(!motionPaused());
    labels();
  };
  const show = (open) => {
    menu.hidden = !open;
    menuButton.setAttribute("aria-expanded", String(open));
    if (open) menu.querySelector("input:checked, select")?.focus({ preventScroll: true });
  };
  menuButton.onclick = () => show(menu.hidden);
  menu.addEventListener("submit", (event) => event.preventDefault());
  menu.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    show(false);
    menuButton.focus();
  });
  document.addEventListener("pointerdown", (event) => {
    if (!menu.hidden && !tools.contains(event.target)) show(false);
  });
  menu.addEventListener("change", ({ target }) => {
    if (target.name === "time") {
      pick(target.value);
      refresh();
    }
    if (target.name === "level") setGraphics(target.value);
  });
  const ask = tools.querySelector("[data-weather]");
  if (ask) {
    ask.onclick = async () => {
      ask.disabled = true;
      const note = tools.querySelector("[data-weather-note]");
      const [{ SOURCE, loadWeather }, { skyWords }] = await Promise.all([import("../environment/weather.js"), import("../companion/facts.js")]);
      live = await loadWeather();
      note.replaceChildren(live ? `${t("Bengaluru")}: ${Math.round(live.sky.temperature)} °C, ${skyWords(live.sky.code, root.lang)}. ` : t("The weather could not be loaded. The street keeps its ordinary sky."));
      if (live) note.append(Object.assign(document.createElement("a"), { href: SOURCE.url, textContent: SOURCE.name, target: "_blank", rel: "noopener noreferrer" }), ` (${SOURCE.licence})`);
      ask.hidden = Boolean(live);
      ask.disabled = false;
      refresh();
    };
  }
  const slot = document.querySelector(".scene-slot"); // in the header, where a page has a form at the bottom
  if (slot) tools.classList.add("in-bar");
  (slot ?? document.body).append(tools);
  labels();

  addEventListener("vigilia:language", labels);
  addEventListener("vigilia:motion", labels);
  if (real) setInterval(() => document.hidden || refresh(), 60000);
  else addEventListener("vigilia:theme", ({ detail }) => {
    // the sun and moon switch in the header also turns day into night here
    const dark = skyPhase(sunAt(new Date()).altitude) === "night";
    pick(detail === "dark" ? (dark ? "now" : "night") : dark ? "morning" : "now");
    refresh();
    labels();
  });
  addEventListener("vigilia:graphics", () => {
    labels();
    close();
    host.classList.remove("is-still");
    tries = 0;
    start();
  });
  document.addEventListener("visibilitychange", start);
  addEventListener("pagehide", close); // gives the graphics memory back; a page kept for "back" starts again
  addEventListener("pageshow", (event) => event.persisted && start());
  // after the page itself: when it has loaded and the browser has a moment
  const soon = () => (globalThis.requestIdleCallback ?? ((fn) => setTimeout(fn, 200)))(start, { timeout: 1200 });
  if (document.readyState === "complete") soon();
  else addEventListener("load", soon, { once: true });

  return {
    get scene() {
      return scene;
    },
    refresh,
    /** Stop the scene and give its memory back, until hold(false). */
    hold(on) {
      held = on;
      if (on) close();
      else start();
    },
  };
}
