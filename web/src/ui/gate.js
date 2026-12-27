/** The pages before signing in (log in, sign up, reset, verify, email links, "not found"): the lights, the glass V and the switches. */
import { mountAmbient } from "./ambient.js";
import { startCursorEffects } from "./cursor.js";
import { mountLiquidGlass } from "./glass.js";
import { wants3d } from "./graphics.js";
import { icon } from "./icons.js";
import { mountThemeSwitch } from "./theme.js";

/** What each ribbon of the V stands for, and where on it the sign sits. */
const SIGNS = [["wave", "blue", 0.5], ["walk", "coral", 0.3], ["route", "clear", 0.56]];

/** The drawn V stays unless this window shows it and can draw it in 3D. */
async function drawV() {
  const art = document.querySelector(".gate-art");
  if (!art?.clientWidth || !(await wants3d())) return;
  const anchors = SIGNS.map(([name, ribbon, at]) => {
    const el = document.createElement("span");
    el.innerHTML = icon(name);
    art.append(el);
    return { el, ribbon, at };
  });
  const { mountV } = await import("../three/vglass.js");
  if (mountV(art, { anchors })) art.classList.add("is-3d");
}

export function mountGate() {
  mountThemeSwitch();
  mountAmbient();
  mountLiquidGlass();
  startCursorEffects();
  drawV().catch(() => {}); // the picture stays
}
