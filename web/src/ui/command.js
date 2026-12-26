/**
 * The page side of the command centre on the overview: what is true right now, in words and numbers, the
 * walk signal, the labels that stand at things in the harbour, and the harbour itself behind it all.
 * The words are complete without the harbour. Both show what companion/readings.js knows.
 */
import { factRows, readingAge, walkingAdvice } from "../companion/facts.js";
import { readings } from "../companion/readings.js";
import { SOURCE } from "../environment/weather.js";
import { mountHarbour } from "./living.js";
import { calledName } from "./pets.js";
import { mountSpots } from "./spots.js";
import { esc, icon } from "./shell.js";

const MINUTE = 60000;
const TEXT = {
  en: {
    title: "Right now in Bengaluru", source: "Weather and sea level:",
    fine: "Good weather for a walk", care: "Take care on a walk now", wait: "Better to wait", none: "Look outside before you go",
    walk: "Start a walk", contacts: "Contacts", nearby: "Nearby help", activity: "Activity", settings: "Settings",
    talk: (name) => (name ? `Talk to ${name}` : "Talk"), places: "Places in the harbour",
  },
  kn: {
    title: "ಬೆಂಗಳೂರಿನಲ್ಲಿ ಈಗ", source: "ಹವಾಮಾನ ಮತ್ತು ಸಮುದ್ರ ಮಟ್ಟ:",
    fine: "ನಡೆಯಲು ಒಳ್ಳೆಯ ಹವಾಮಾನ", care: "ಈಗ ಎಚ್ಚರಿಕೆಯಿಂದ ನಡೆಯಿರಿ", wait: "ಸ್ವಲ್ಪ ಕಾಯುವುದು ಒಳ್ಳೆಯದು", none: "ಹೊರಡುವ ಮೊದಲು ಹೊರಗೆ ನೋಡಿ",
    walk: "ನಡಿಗೆ ಆರಂಭಿಸಿ", contacts: "ಸಂಪರ್ಕಗಳು", nearby: "ಹತ್ತಿರದ ಸಹಾಯ", activity: "ಚಟುವಟಿಕೆ", settings: "ಸೆಟ್ಟಿಂಗ್‌ಗಳು",
    talk: (name) => (name ? `${name} ಜೊತೆ ಮಾತನಾಡಿ` : "ಮಾತನಾಡಿ"), places: "ಬಂದರಿನ ಸ್ಥಳಗಳು",
  },
};
/** The labels: where they lead and their icon. */
const PLACES = { walk: ["/session", "walk"], contacts: ["/contacts", "contacts"], nearby: ["/nearby", "nearby"], activity: ["/activity", "activity"], settings: ["/settings", "settings"] };
/** The same three shapes as the lamps of the signal mast: circle, triangle, octagon. */
const SHAPE = {
  fine: '<circle cx="12" cy="12" r="9"/>',
  care: '<path d="M12 3.2 21.6 20H2.4z"/>',
  wait: '<path d="M8.1 2.6h7.8l5.5 5.5v7.8l-5.5 5.5H8.1l-5.5-5.5V8.1z"/>',
  none: '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="3 3"/>',
};
/** Things in the harbour that stand for a reading. */
const READING = { signal: "walk-now", vane: "wind", weather: "weather", tide: "sea", light: "connection" };
const lang = () => (document.documentElement.lang === "kn" ? "kn" : "en");

/** Fills #now and #walk-now and labels the harbour. begin() starts it, once somebody is signed in. */
export function mountCommand() {
  const $ = (s) => document.querySelector(s);
  const now = $("#now"), walk = $("#walk-now"), layer = $("#spots"), first = $(".command"), levels = $(".levels");
  let scene = null, row = -1;

  // ---- in words
  function words() {
    const l = lang(), w = TEXT[l], at = Date.now(), state = readings.now;
    const counted = state.contacts && { accepted: state.contacts.filter((c) => c.accepted).length, pending: state.contacts.filter((c) => !c.accepted).length };
    const rows = factRows({ ...state, contacts: counted, now: at }, l);
    $("#now-title").textContent = w.title;
    $("#now-age").textContent = readingAge(state.live, l);
    now.querySelector("dl").innerHTML = rows.map((r) => `<div data-reading="${r.id}"><dt>${esc(r.label)}</dt><dd><b>${esc(r.value)}</b>${r.note ? `<span>${esc(r.note)}</span>` : ""}</dd></div>`).join("");
    $("#now-source").innerHTML = `${esc(w.source)} <a href="${SOURCE.url}" target="_blank" rel="noopener noreferrer">${SOURCE.name}</a> (<a href="${SOURCE.licenceUrl}" target="_blank" rel="noopener noreferrer">${SOURCE.licence}</a>)`;
    const { care, lines } = walkingAdvice(state.live ?? null, at, l);
    walk.dataset.care = care ?? "none";
    walk.innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${SHAPE[care ?? "none"]}</svg><p><b>${esc(w[care ?? "none"])}</b>${lines.filter((line) => line !== `${w[care]}.`).slice(0, 2).map((line) => ` <span>${esc(line)}</span>`).join("")}</p>`;
    walk.hidden = false;
    scene?.world.measure(); // longer words leave the harbour less room
  }
  /** Each label stays hidden until the harbour has said where it belongs. */
  function labels() {
    const w = TEXT[lang()];
    layer.setAttribute("aria-label", w.places);
    layer.innerHTML = `<button type="button" class="is-hidden" data-spot="talk">${icon("mic")}<span>${esc(w.talk(calledName()))}</span></button>${Object.entries(PLACES).map(([id, [href, ic]]) => `<a href="${href}" class="is-hidden" data-spot="${id}">${icon(ic)}<span>${esc(w[id])}</span></a>`).join("")}`;
    spots.measure();
  }

  // ---- the harbour
  /** The part of the first screen that nothing covers. */
  function area() {
    const open = first.querySelector(".command-view").getBoundingClientRect(), top = scrollY + open.top;
    return { left: open.left + 4, right: open.right - 4, top: top + 4, bottom: top + open.height };
  }
  /** The same for the camera, with a margin for the labels above and beside what they name. */
  const room = () => {
    const { left, right, top, bottom } = area();
    return right - left < 160 || bottom - top < 160 ? null : { x: left + 48, y: top + 40, w: right - left - 84, h: bottom - top - 52 };
  };
  const tools = () => {
    const box = first.querySelector(".scene-tools")?.getBoundingClientRect();
    return box ? [{ x: box.left, y: scrollY + box.top, w: box.width, h: box.height }] : [];
  };
  const spots = mountSpots(layer, { area, keep: { weather: [52, 4, 48], signal: [36, 4, 100] }, taken: tools });
  const point = (id) => {
    const target = id === "walk-now" ? walk : now.querySelector(`[data-reading="${id}"]`);
    if (!target) return;
    target.classList.remove("is-asked");
    void target.offsetWidth; // starts the highlight again
    target.classList.add("is-asked");
  };
  /** Someone touched a thing in the harbour: go where its label goes, or show its reading. */
  function touched(kind) {
    const label = { keeper: "talk", signpost: "nearby", logbook: "activity", compass: "settings", lantern: "walk", boat: "contacts" }[kind];
    if (label) layer.querySelector(`[data-spot="${label}"]`)?.click();
    else if (READING[kind]) point(READING[kind]);
    return Boolean(label);
  }
  layer.addEventListener("click", (event) => {
    if (event.target.closest('[data-spot="talk"]')) document.querySelector("[data-open-guide]")?.click();
  });
  const begin = () => {
    mountHarbour($(".scene"), {
      room,
      touched,
      track: spots.track,
      opened(next) {
        scene = next;
        scene.read(row);
        look();
      },
      closed: () => (scene = null),
    });
  };

  /** Which part of the page is being read decides where the harbour is seen from. */
  let queued = 0;
  function look() {
    queued = 0;
    const height = innerHeight, steps = levels.getBoundingClientRect();
    const place = first.getBoundingClientRect().bottom > height * 0.42 ? "command" : steps.top < height * 0.8 ? "lamps" : "below";
    const lit = place === "lamps" ? Math.min(4, Math.max(0, Math.floor(((height * 0.86 - steps.top) / Math.max(1, steps.height * 0.9)) * 5))) : -1;
    if (hovered < 0) read(lit);
    scene?.look(place);
  }
  const read = (index) => {
    if (index === row) return;
    row = index;
    levels.querySelectorAll(".step").forEach((step, i) => step.classList.toggle("is-lit", i <= row));
    scene?.read(row);
  };
  let hovered = -1;
  levels.querySelectorAll(".step").forEach((step, i) => {
    step.addEventListener("pointerenter", () => read((hovered = i)));
    step.addEventListener("pointerleave", () => {
      hovered = -1;
      look();
    });
  });
  const later = () => {
    queued ||= requestAnimationFrame(look);
  };
  addEventListener("scroll", later, { passive: true });
  addEventListener("resize", () => {
    spots.measure();
    later();
  });

  labels();
  words();
  readings.on(words);
  setInterval(() => document.hidden || words(), MINUTE);
  addEventListener("vigilia:language", () => {
    labels();
    words();
  });
  addEventListener("vigilia:pet", labels);
  document.fonts?.ready.then(() => spots.measure());
  return { begin };
}
