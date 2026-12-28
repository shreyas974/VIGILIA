// The front page: a practice walk through a small street, the assistant, what VIGILIA does and what it cannot
// do. Everything the street stands for is also written on the page, so it works the same without 3D.

import "../i18n.js";
import { Companion } from "../assistant/core.js";
import { mountAssistant } from "../assistant/panel.js";
import { modelTable } from "../model-report.js";
import { mountAmbient } from "../ui/ambient.js";
import { startCursorEffects } from "../ui/cursor.js";
import { mountDock } from "../ui/dock.js";
import { mountLiquidGlass } from "../ui/glass.js";
import { wants3d } from "../ui/graphics.js";
import { mountThemeSwitch } from "../ui/theme.js";
import { toast } from "../ui/toast.js";

const $ = (s) => document.querySelector(s);
mountThemeSwitch();
$("#models").innerHTML = modelTable();
mountAmbient();
mountLiquidGlass();
startCursorEffects();

// The assistant knows nothing about a visitor: it answers from what this page can see.
const visitor = new Companion({
  page: "front page", uid: "visitor", readings: () => ({ allowed: true, live: null, contacts: null, alerts: 0, online: navigator.onLine }),
  read: () => ({ online: navigator.onLine, contacts: null }),
  press: { options() {}, help: () => location.assign("tel:112"), // words alone never open the telephone
    start: () => location.assign("/session") },
});
visitor.visitor = true; // no "Hey Vigilia" here: this page has no place that always shows that the microphone is on
const panel = mountAssistant($("#assistant"), visitor);
panel.check();
mountDock({ plain: true, onPress: () => panel.focus() });

const SAYS = {
  depart: "Ready when you are. Choose where you want to go.",
  check: "How are you doing? In a real walk you answer “I'm okay” or ask for help.",
  arrive: "You have arrived. You end the walk yourself.",
};
let street = null, step = "depart";
for (const button of document.querySelectorAll("[data-street-step]")) {
  button.addEventListener("click", () => {
    step = button.dataset.streetStep;
    for (const other of document.querySelectorAll("[data-street-step]")) other.setAttribute("aria-pressed", String(other === button));
    $("#street-status").textContent = SAYS[step];
    street?.step(step);
  });
}
// The drawn picture is there from the start; the 3D street replaces it once it is on screen.
const stage = $(".street-stage");
wants3d().then((yes) => {
  if (!yes) return;
  const seen = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    seen.disconnect();
    import("../three/street-scene.js").then(({ createStreet }) => {
      street = createStreet(stage);
      street?.step(step);
    }).catch(() => {}); // the picture stays
  });
  seen.observe(stage);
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
