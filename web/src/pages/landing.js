// Home page: one walk along the street, from "now" to the next sunrise. Each section is a stop; three/landing.js
// goes there while the page scrolls. The Guide anyone can try without an account (picture cards,
// push-to-talk on the device, optional read-aloud; nothing is saved or sent), a practice walk, the
// check-in moment, the research table, and "Open your app" for people signed in.
// Everything the scene shows is also written here, so the page works the same without it.

import "../i18n.js";
import { resultsTable } from "../research.js";
import { toast } from "../ui/toast.js";
import { mountThemeSwitch } from "../ui/theme.js";
import { mountGuide } from "../guide/panel.js";
import { sceneMood } from "../companion/mood.js";
import { startCursorEffects } from "../ui/cursor.js";
import { sceneFiles } from "../ui/living.js";
import { companionLook } from "../ui/pets.js";
import { mountScene } from "../ui/scene.js";

const $ = (s) => document.querySelector(s);
const lang = () => document.documentElement.lang === "kn" ? "kn" : "en";

mountThemeSwitch();
startCursorEffects();

const guideRoot = $("#guide .guide-root");
const guide = mountGuide(guideRoot, { mode: "public", page: "landing", voiceFirst: true });
const call = $("#hero-actions .street-emergency").cloneNode(true); // 112 is at the top and beside the Guide
guideRoot.querySelector(".guide-secondary-slot").append(call);

let selected = "depart", user = null, street = null;
const words = {
  en: {
    overline: "The walk companion", title: "A light on", accent: "the way home",
    intro: "Tell me what you need, or tap a picture. I can help you plan a walk, check in at a time you choose, or find nearby help.",
    talk: "Talk or tap", emergency: "Call 112", limit: "A student research prototype, not an emergency service.",
    signup: "Create your account to start a real walk", open: "Open your app",
    deepu: "Talk to Deepu", deepuIntro: "Deepu is a street dog with a small lamp, and walks with you. Speak, or tap a picture. Your voice stays on this device.",
    preview: "Try a practice walk", fictional: "Deepu walks from the bus stop to the door. Nothing is sent, and this is not a real route.",
    depart: "Start", check: "Check in", arrive: "Arrive", stages: "Practice walk stages",
    departReply: "Ready when you are. Set a time for me to check in.",
    checkReply: "How are you doing? In a real walk, choose ‘I’m okay’ or ask for help.",
    arriveReply: "You’ve arrived. End your walk to stop the session.",
  },
  kn: {
    overline: "ನಡಿಗೆಯ ಸಂಗಾತಿ", title: "ಮನೆಯ ದಾರಿಯಲ್ಲಿ", accent: "ಒಂದು ಬೆಳಕು",
    intro: "ಏನು ಬೇಕು ಎಂದು ಹೇಳಿ ಅಥವಾ ಚಿತ್ರವನ್ನು ಒತ್ತಿ. ನಡಿಗೆ ಆರಂಭಿಸಲು, ನಿಮ್ಮನ್ನು ವಿಚಾರಿಸುವ ಸಮಯವನ್ನು ನಿಗದಿಪಡಿಸಲು ಅಥವಾ ಹತ್ತಿರದ ಸಹಾಯ ಹುಡುಕಲು ನೆರವಾಗುತ್ತೇನೆ.",
    talk: "ಮಾತಾಡಿ ಅಥವಾ ಒತ್ತಿ", emergency: "112 ಗೆ ಕರೆ ಮಾಡಿ", limit: "ಇದು ವಿದ್ಯಾರ್ಥಿಗಳ ಸಂಶೋಧನಾ ಮಾದರಿ, ತುರ್ತು ಸೇವೆಯಲ್ಲ.",
    signup: "ನಡಿಗೆ ಆರಂಭಿಸಲು ಖಾತೆ ರಚಿಸಿ", open: "ನಿಮ್ಮ ಆ್ಯಪ್ ತೆರೆಯಿರಿ",
    deepu: "ದೀಪು ಜೊತೆ ಮಾತಾಡಿ", deepuIntro: "ದೀಪು ಪುಟ್ಟ ದೀಪವಿರುವ ಬೀದಿ ನಾಯಿ, ನಿಮ್ಮ ಜೊತೆ ನಡೆಯುತ್ತದೆ. ಮಾತಾಡಿ ಅಥವಾ ಚಿತ್ರವನ್ನು ಒತ್ತಿ. ನಿಮ್ಮ ಧ್ವನಿ ಈ ಸಾಧನದಲ್ಲೇ ಇರುತ್ತದೆ.",
    preview: "ಅಭ್ಯಾಸದ ನಡಿಗೆ ಮಾಡಿ ನೋಡಿ", fictional: "ದೀಪು ಬಸ್ ನಿಲ್ದಾಣದಿಂದ ಮನೆ ಬಾಗಿಲಿಗೆ ನಡೆಯುತ್ತದೆ. ಏನನ್ನೂ ಕಳುಹಿಸುವುದಿಲ್ಲ, ಇದು ನಿಜವಾದ ಮಾರ್ಗವಲ್ಲ.",
    depart: "ಆರಂಭಿಸಿ", check: "ವಿಚಾರಣೆ", arrive: "ತಲುಪಿ", stages: "ಅಭ್ಯಾಸದ ನಡಿಗೆಯ ಹಂತಗಳು",
    departReply: "ನೀವು ಸಿದ್ಧರಾದಾಗ ಆರಂಭಿಸಿ. ನಿಮ್ಮನ್ನು ವಿಚಾರಿಸಲು ಸಮಯ ಆರಿಸಿ.",
    checkReply: "ನೀವು ಹೇಗಿದ್ದೀರಿ? ನಿಜವಾದ ನಡಿಗೆಯಲ್ಲಿ ‘ನಾನು ಚೆನ್ನಾಗಿದ್ದೇನೆ’ ಎಂದು ಆಯ್ಕೆ ಮಾಡಿ ಅಥವಾ ಸಹಾಯ ಕೇಳಿ.",
    arriveReply: "ನೀವು ತಲುಪಿದ್ದೀರಿ. ಸೆಷನ್ ನಿಲ್ಲಿಸಲು ನಡಿಗೆಯನ್ನು ಮುಗಿಸಿ.",
  },
};
function label() {
  const copy = words[lang()];
  $("#street-status").dataset.streetCopy = `${selected}Reply`;
  $("#hero-start").dataset.streetCopy = user ? "open" : "signup";
  $(".street-steps").setAttribute("aria-label", copy.stages);
  for (const node of document.querySelectorAll("[data-street-copy]")) {
    const value = copy[node.dataset.streetCopy];
    if (node.textContent !== value) node.textContent = value;
  }
}
label();
addEventListener("vigilia:language", label);
$("#try-guide").addEventListener("click", () => $("#guide-title").focus({ preventScroll: true }));

// ---- the street
const stops = [...document.querySelectorAll(".stop[data-place]")].map((el) => ({ el, card: el.querySelector(".deck, .on-sky"), place: el.dataset.place }));
mountScene($(".scene"), {
  name: "landing",
  files: sceneFiles,
  weather: true,
  talk: "#guide",
  async open(host, options) {
    const { openLanding } = await import("../three/landing.js");
    return openLanding(host, { ...options, sections: stops, pet: companionLook(), talk: () => $("#try-guide").click() });
  },
  opened(scene) {
    street = scene;
    street.step(selected);
    street.read(lit);
  },
  closed: () => (street = null),
});

for (const button of document.querySelectorAll("[data-street-step]")) {
  button.addEventListener("click", () => {
    selected = button.dataset.streetStep;
    for (const b of document.querySelectorAll("[data-street-step]")) b.setAttribute("aria-pressed", String(b === button));
    street?.step(selected);
    label();
  });
}

for (const button of document.querySelectorAll("[data-check]")) {
  button.onclick = () => {
    street?.answer(button.dataset.check);
    toast(button.dataset.check === "ok"
      ? "In a session, this tells VIGILIA you are fine, and it calms down."
      : "In a session, this sends a help request to your accepted contacts in their VIGILIA app, then offers to share your location.");
  };
}

guideRoot.addEventListener("vigilia:guide-state", ({ detail }) => street?.mood(sceneMood(detail)));

// The five steps: a street lamp lights for each one that has been read.
const how = $("#how"), rows = [...how.querySelectorAll("li")];
let lit = -2, waiting = false;
const STILL = { arrive: "now", lamps: "levels", ahead: "now", ask: "walk", practice: "walk", privacy: "settings", close: "home" };
function readSteps() {
  waiting = false;
  const { place } = stops.findLast(({ el }) => el.getBoundingClientRect().top < innerHeight * 0.5) ?? stops[0];
  $(".scene").dataset.still = STILL[place] ?? place; // seen when the scene cannot be drawn
  const box = how.getBoundingClientRect(), long = box.height - innerHeight;
  const count = long > innerHeight * 0.5
    ? Math.floor(Math.max(0, Math.min(1, (0.2 * innerHeight - box.top) / (long * 0.86))) * rows.length + 0.001)
    : rows.filter((row) => row.getBoundingClientRect().top < innerHeight * 0.74).length;
  if (count - 1 === lit) return;
  lit = count - 1;
  rows.forEach((row, i) => row.classList.toggle("is-lit", i <= lit));
  street?.read(lit);
}
addEventListener("scroll", () => {
  if (waiting) return;
  waiting = true;
  requestAnimationFrame(readSteps);
}, { passive: true });
readSteps();

$("#research-table").innerHTML = resultsTable();
guide.startOnEntry(); // only one turn and only after prior opt-in and existing browser permission

// Firebase only to swap the sign-up buttons for signed-in people: loaded after the page is drawn,
// so nothing above waits for it.
const { firstUser } = await import("../firebase.js");
user = await firstUser;
if (user) {
  for (const id of ["#nav-start", "#hero-start", "#close-start"]) {
    $(id).href = "/app";
    if (id !== "#hero-start") $(id).textContent = "Open your app";
  }
  $("#nav-login").hidden = true;
  label();
}
