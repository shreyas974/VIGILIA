// 404 page: ambient fireflies, liquid glass, live cursor and a playful slowly rotating 3D glass V.
import "../i18n.js";
import { mountAmbient, burstParticles } from "../ui/ambient.js";
import { mountLiquidGlass } from "../ui/glass.js";
import { startCursorEffects } from "../ui/cursor.js";

mountAmbient();
mountLiquidGlass();
startCursorEffects();

const host = document.querySelector(".lost-v-wrap");
if (host) {
  import("../three/vglass.js")
    .then(({ mountV }) => {
      if (mountV(host, { scale: 0.95, idleSpin: true })) host.classList.add("is-3d");
    })
    .catch(() => {});
  host.addEventListener("click", (event) => {
    burstParticles(event.clientX, event.clientY, { count: 16 });
  });
}
