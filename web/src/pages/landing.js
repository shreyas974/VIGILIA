// The front page: the clay companion, a box to talk to it, a practice walk through a small street, the five levels, and
// what VIGILIA cannot do. Everything the pictures stand for is also written, so the page works the same without 3D.

import "../i18n.js";
import { Companion } from "../assistant/core.js";
import { mountAssistant } from "../assistant/panel.js";
import { modelTable } from "../model-report.js";
import { stillness, wants3d } from "../ui/graphics.js";
import { riseOnScroll } from "../ui/motion.js";

import { mountFlipbook } from "../ui/flipbook.js";
import { enliven } from "../ui/pet-life.js";
import { mountThemeSwitch } from "../ui/theme.js";
import { toast } from "../ui/toast.js";

const $ = (s) => document.querySelector(s);
mountThemeSwitch();
$("#models").innerHTML = modelTable();

// The assistant knows nothing about a visitor: it answers from what this page can see.
const visitor = new Companion({
  page: "front page", uid: "visitor", readings: () => ({ allowed: true, live: null, contacts: null, alerts: 0, online: navigator.onLine }),
  read: () => ({ online: navigator.onLine, contacts: null }),
  press: { options() {}, help: () => location.assign("tel:112"), // words alone never open the telephone
    start: () => location.assign("/session") },
});
visitor.visitor = true; // no "Hey Vigilia" here: this page has no place that always shows that the microphone is on
const box = $("#assistant"), panel = mountAssistant(box, visitor, { ideas: ["What can you do?", "Find a nearby hospital", "Is my microphone working?"] });
box.addEventListener("va-status", ({ detail }) => {
  $("#ask-voice").textContent = detail.voice ? "Hold the button and speak, or type." : "Voice is not available here. It runs only on the project team's own computer. You can type.";
});
panel.check();

const SAYS = {
  depart: "Ready when you are. Choose where you want to go.",
  check: "Are you okay?",
  arrive: "You have arrived. You end the walk yourself.",
};
let street = null, step = "depart";
for (const button of document.querySelectorAll("[data-street-step]")) {
  button.addEventListener("click", () => {
    step = button.dataset.streetStep;
    for (const other of document.querySelectorAll("[data-street-step]")) other.setAttribute("aria-pressed", String(other === button));
    $("#walk-ask").hidden = step !== "check";
    $("#street-status").textContent = SAYS[step];
    street?.step(step);
  });
}

// The five levels along the track: one is chosen and explained.
const track = $(".track"), stops = [...track.querySelectorAll("li")];
stops.forEach((stop, level) => stop.querySelector("button").addEventListener("click", () => {
  track.dataset.level = level;
  for (const other of stops) {
    other.classList.toggle("on", other === stop);
    other.querySelector("button").setAttribute("aria-pressed", String(other === stop));
  }
}));

// The still pictures are there from the start. The live ones come once the page has settled, and only the one that is
// being looked at moves.
const stage = $(".street-stage"), host = $("#hero-pet");
let pet = null, onStreet = false;
enliven({ host, page: "front", actor: () => (onStreet ? null : pet), pet: () => "dog" });
const turns = () => {
  pet?.hold(onStreet);
  street?.hold(!onStreet);
};
riseOnScroll(".public h2, .notice, .walk-note, .track, .facts > div, .private-col, .missed li, .table-wrap, .end-card");
new IntersectionObserver(([entry]) => $(".notices").classList.toggle("seen-now", entry.isIntersecting)).observe($(".notice-cards"));
// The giant word stands a little further back than the dog, and feels it when the dog lands or sneezes.
const word = $(".hero-word"), calm = stillness();
addEventListener("pointermove", ({ clientX, clientY, pointerType }) => {
  if (pointerType === "touch" || calm.matches || scrollY > innerHeight) return;
  $(".hero-stage").style.setProperty("--px", `${((0.5 - clientX / innerWidth) * 26).toFixed(1)}px`);
  $(".hero-stage").style.setProperty("--py", `${((0.5 - clientY / innerHeight) * 14).toFixed(1)}px`);
}, { passive: true });
document.addEventListener("vigilia:pet-act", ({ detail }) => {
  const after = { jump: 900, sneeze: 1450, dance: 300, startled: 550, faint: 1300 }[detail.act];
  if (after && !calm.matches) setTimeout(() => {
    word.classList.add("shaken");
    setTimeout(() => word.classList.remove("shaken"), 850);
  }, after);
});

const near = (element, margin) => new Promise((seen) => {
  const watch = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    watch.disconnect();
    seen();
  }, { rootMargin: margin });
  watch.observe(element);
});
wants3d().then(async (yes) => {
  if (!yes) return;
  new IntersectionObserver(([entry]) => {
    onStreet = entry.isIntersecting;
    turns();
  }, { rootMargin: "-30% 0px -30% 0px" }).observe(stage);
  near(host, "0px").then(async () => {
    const { mountCompanion } = await import("../three/companion.js");
    pet = await mountCompanion(host, { view: "hero" });
    pet?.pose(visitor.doing);
    turns();
  }).catch(() => {}); // the picture stays
  visitor.addEventListener("state", () => pet?.pose(visitor.doing));
  near(stage, "200px").then(async () => {
    const { createStreet } = await import("../three/street-scene.js");
    let round = 0;
    const build = async () => {
      const mine = (round += 1);
      street?.destroy();
      street = null;
      const made = await createStreet(stage);
      if (mine !== round) return made?.destroy(); // the look was changed again meanwhile
      street = made;
      street?.step(step);
      turns();
    };
    await build();
    addEventListener("vigilia:theme", () => build().catch(() => {}));
  }).catch(() => {});
});

// The dog at the end of the page dances when somebody comes by, and laughs when it is pressed.
const last = $(".end-pet");
near(last, "120px").then(() => {
  const film = mountFlipbook(last);
  new IntersectionObserver(([entry]) => entry.isIntersecting && film.act("dance"), { threshold: 0.8 }).observe(last);
  last.addEventListener("click", () => film.act("laugh"));
});

for (const button of document.querySelectorAll("[data-check]")) {
  button.addEventListener("click", () => {
    toast(button.dataset.check === "ok"
      ? "On a journey, this tells VIGILIA that you are fine."
      : "On a journey, this opens the ways to get help: call 112, or ask the contacts who accepted.");
  });
}

// Firebase only to swap the sign-up buttons for signed-in people: loaded after the page is drawn.
const { firstUser } = await import("../firebase.js");
if (await firstUser) {
  for (const id of ["#nav-start", "#end-start"]) Object.assign($(id), { href: "/app", textContent: "Open VIGILIA" });
  $("#nav-login").hidden = true;
}
