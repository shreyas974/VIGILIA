/**
 * The overview: the companion leads along a street, and each stop shows one thing VIGILIA does. This is
 * the page side of it: the words that change (the greeting, what is true right now, the last walks), the
 * tour (ui/tour.js) and the street behind it (ui/living.js). The cards are complete without the street,
 * and both show what companion/readings.js knows.
 */
import { clock, factRows, readingAge, walkingAdvice } from "../companion/facts.js";
import { readings } from "../companion/readings.js";
import { SOURCE } from "../environment/weather.js";
import { motionAllowed } from "../three/quality.js";
import { mountStreet } from "./living.js";
import { calledName } from "./pets.js";
import { esc, icon } from "./shell.js";
import { STEPS } from "./signals.js";
import { mountTour, toured } from "./tour.js";

const MINUTE = 60000;
const TEXT = {
  en: {
    title: (name) => (name ? `Walk with me, ${name}` : "Walk with me"),
    first: (pet) => `${pet ? `I’m ${pet}. ` : ""}This street is your dashboard. Every stop shows one thing VIGILIA can do for you, and the last stop is your door.`,
    again: "Everything is where you left it. Start a walk, or come along the street with me again.",
    now: "Right now in Bengaluru", source: "Weather:",
    fine: "Good weather for a walk", care: "Take care on a walk now", wait: "Better to wait", none: "Look outside before you go",
  },
  kn: {
    title: (name) => (name ? `ನನ್ನ ಜೊತೆ ಬನ್ನಿ, ${name}` : "ನನ್ನ ಜೊತೆ ಬನ್ನಿ"),
    first: (pet) => `${pet ? `ನಾನು ${pet}. ` : ""}ಈ ಬೀದಿಯೇ ನಿಮ್ಮ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್. ಪ್ರತಿ ನಿಲ್ದಾಣವೂ VIGILIA ನಿಮಗಾಗಿ ಮಾಡುವ ಒಂದು ಕೆಲಸ ತೋರಿಸುತ್ತದೆ. ಕೊನೆಯ ನಿಲ್ದಾಣ ನಿಮ್ಮ ಮನೆ ಬಾಗಿಲು.`,
    again: "ಎಲ್ಲವೂ ಇದ್ದ ಜಾಗದಲ್ಲೇ ಇದೆ. ನಡಿಗೆ ಆರಂಭಿಸಿ, ಅಥವಾ ಮತ್ತೆ ನನ್ನ ಜೊತೆ ಬೀದಿಯಲ್ಲಿ ಬನ್ನಿ.",
    now: "ಬೆಂಗಳೂರಿನಲ್ಲಿ ಈಗ", source: "ಹವಾಮಾನ:",
    fine: "ನಡೆಯಲು ಒಳ್ಳೆಯ ಹವಾಮಾನ", care: "ಈಗ ಎಚ್ಚರಿಕೆಯಿಂದ ನಡೆಯಿರಿ", wait: "ಸ್ವಲ್ಪ ಕಾಯುವುದು ಒಳ್ಳೆಯದು", none: "ಹೊರಡುವ ಮೊದಲು ಹೊರಗೆ ನೋಡಿ",
  },
};
/** Three shapes and three colours, so that the advice can be told apart without the colour. */
const SHAPE = {
  fine: '<circle cx="12" cy="12" r="9"/>',
  care: '<path d="M12 3.2 21.6 20H2.4z"/>',
  wait: '<path d="M8.1 2.6h7.8l5.5 5.5v7.8l-5.5 5.5H8.1l-5.5-5.5V8.1z"/>',
  none: '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="3 3"/>',
};
/** Milliseconds each row of these stops is shown in the street, when somebody comes there. */
const SHOWN = { notice: 1700, levels: 1300 };
const CAME = "vigiliaCameIn", FAR = [0.7, 17];
const lang = () => (document.documentElement.lang === "kn" ? "kn" : "en");

/** The part of a name to call somebody by, or "" when there is only an address. */
export function firstName(name) {
  const text = String(name ?? "").trim();
  return text.includes("@") ? "" : (text.split(/\s+/)[0] ?? "").slice(0, 24);
}

/** Draws the page. begin() opens the street, once somebody is signed in. */
export function mountCommand() {
  const $ = (s) => document.querySelector(s), main = $("#main"), now = $("#now"), walk = $("#walk-now");
  const known = toured(); // before this visit
  let name = "", scene = null, street = null, playing = false;
  for (const el of main.querySelectorAll("[data-icon]")) el.innerHTML = icon(el.dataset.icon);

  // ---- the words that change
  function greet() {
    const w = TEXT[lang()];
    $("#t-now").textContent = w.title(name);
    $("#hello").textContent = known ? w.again : w.first(calledName());
  }
  function words() {
    const l = lang(), w = TEXT[l], at = Date.now(), state = readings.now;
    const counted = state.contacts && { accepted: state.contacts.filter((c) => c.accepted).length, pending: state.contacts.filter((c) => !c.accepted).length };
    $("#now-title").textContent = w.now;
    $("#now-age").textContent = readingAge(state.live, l);
    now.querySelector("dl").innerHTML = factRows({ ...state, contacts: counted, now: at }, l).map((r) => `<div data-reading="${r.id}"><dt>${esc(r.label)}</dt><dd><b>${esc(r.value)}</b>${r.note ? `<span>${esc(r.note)}</span>` : ""}</dd></div>`).join("");
    $("#now-source").innerHTML = `${esc(w.source)} <a href="${SOURCE.url}" target="_blank" rel="noopener noreferrer">${SOURCE.name}</a> (<a href="${SOURCE.licenceUrl}" target="_blank" rel="noopener noreferrer">${SOURCE.licence}</a>)`;
    const { care, lines } = walkingAdvice(state.live ?? null, at, l);
    walk.dataset.care = care ?? "none";
    walk.innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${SHAPE[care ?? "none"]}</svg><p><b>${esc(w[care ?? "none"])}</b>${lines.filter((line) => line !== `${w[care]}.`).slice(0, 2).map((line) => ` <span>${esc(line)}</span>`).join("")}</p>`;
    walk.hidden = false;
    scene?.measure(); // a longer card leaves the street less room
  }

  // ---- the five signals and the five steps: the row and its thing in the street belong together
  const rows = Object.fromEntries(Object.keys(SHOWN).map((place) => [place, [...main.querySelectorAll(`[data-lights="${place}"] > li`)]]));
  let showing = 0;
  function light(place, index) {
    rows[place].forEach((row, i) => row.classList.toggle("is-lit", index >= 0 && (place === "levels" ? i <= index : i === index)));
    if (place === "levels") scene?.read(index);
    else scene?.signal(index);
  }
  /** One after another, once, for whoever has just come to the stop. */
  function through(place, index = 0) {
    clearTimeout(showing);
    if (!SHOWN[place] || !scene || !motionAllowed()) return;
    showing = setTimeout(() => {
      light(place, index);
      showing = setTimeout(() => (index < 4 ? through(place, index + 1) : light(place, -1)), SHOWN[place]);
    }, index ? 0 : 900);
  }
  for (const [place, list] of Object.entries(rows)) {
    const over = (index) => {
      clearTimeout(showing);
      light(place, index);
    };
    list.forEach((row, i) => {
      row.addEventListener("pointerenter", () => over(i));
      row.addEventListener("click", () => over(i)); // a tap: there is nothing to point with
    });
    list[0].parentElement.addEventListener("pointerleave", (event) => event.pointerType === "mouse" && over(-1));
  }

  // ---- the tour, and the street
  const tour = mountTour(main, {
    entered(place) {
      $(".scene").dataset.still = place;
      for (const other of Object.keys(SHOWN)) light(other, -1);
      through(place);
    },
    lead: (place) => scene?.lead(place),
    lips: (shapes) => scene?.say(shapes),
    playing: (on) => (playing = on),
  });
  /** On the first look of a visit the companion comes running; otherwise it is there. */
  function from() {
    try {
      if (sessionStorage.getItem(CAME)) return null;
      sessionStorage.setItem(CAME, "yes");
    } catch {
      return null;
    }
    return tour.place === "now" ? FAR : null;
  }
  function begin() {
    street ??= mountStreet($(".scene"), {
      sections: tour.stops,
      from,
      touched: (thing) => thing !== "pet" && tour.go(thing),
      opened(next) {
        scene = next;
        through(tour.place);
      },
      closed: () => (scene = null),
    });
  }

  // ---- the last walks
  let walks;
  function drawWalks() {
    if (walks === undefined) return;
    const l = lang(), day = new Intl.DateTimeFormat(l === "kn" ? "kn-IN" : "en-IN", { day: "numeric", month: "short" });
    $("#walks").innerHTML = walks === null ? '<li><span class="small muted">Your walks could not be loaded right now.</span></li>'
      : !walks.length ? '<li><span class="small muted">No saved walks yet.</span></li>'
        : walks.map((w) => `<li><span class="person"><span class="tag${w.level >= 2 ? ` l${w.level}` : ""}">L${w.level}</span><span><b>${esc(STEPS[w.level][1])}</b><span class="tiny muted"><span translate="no">${esc(day.format(w.at))}, ${esc(clock(+w.at, l))}</span> · <span>${w.minutes} min</span></span></span></span></li>`).join("");
    if (walks?.length) $("#walks-say").textContent = "The lamps behind me show how far your last walk went. Every step I took is written down with its reason.";
  }

  const first = known ? $("#walk-first") : $("#stop-now [data-tour-play]"); // what somebody most likely wants
  for (const button of [$("#walk-first"), $("#stop-now [data-tour-play]")]) button.classList.toggle("primary", button === first);
  if (known) first.parentElement.prepend(first);
  greet();
  words();
  readings.on(words);
  setInterval(() => document.hidden || words(), MINUTE);
  addEventListener("vigilia:language", () => {
    greet();
    words();
    drawWalks();
  });
  addEventListener("vigilia:pet", greet);

  return {
    begin,
    /** Somebody's own name, once the profile has been read. */
    called(next) {
      name = firstName(next);
      greet();
    },
    /** The last saved walks, newest first: [{ level, at, minutes }], or null when they could not be read. */
    walked(list) {
      walks = list;
      drawWalks();
      street?.lastWalk(list?.length ? list[0].level : null);
      scene?.measure();
    },
    /** Something more important has come up. */
    interrupt: () => playing && tour.stop(),
  };
}
