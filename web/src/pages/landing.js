// The front page: what VIGILIA does in six chapters, the street behind them, and the way in. Everything the
// street stands for is written on the page, so it works the same without 3D.

import "../i18n.js";
import { modelTable } from "../model-report.js";
import { STREET } from "../three/street-assets.js";
import { mountScene } from "../ui/scene.js";

const $ = (s) => document.querySelector(s);
$("#models").innerHTML = modelTable();

const sections = [...document.querySelectorAll(".chapter")].map((el) => ({ el, card: el.querySelector(".chapter-card"), place: el.dataset.place }));
mountScene($(".scene"), {
  name: "landing",
  files: () => [STREET.mesh, STREET.way],
  async open(host, options) {
    const { openLanding } = await import("../three/landing.js");
    return openLanding(host, { ...options, sections });
  },
});

// Firebase only to swap the sign-up buttons for signed-in people: loaded after the page is drawn.
const { firstUser } = await import("../firebase.js");
if (await firstUser) {
  for (const id of ["#nav-start", "#end-start"]) Object.assign($(id), { href: "/app", textContent: "Open VIGILIA" });
  $("#nav-login").hidden = true;
}
