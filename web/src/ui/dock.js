/**
 * The companion in the corner of a page: it shows what the assistant is doing, and a press opens it. It can
 * be dragged to another corner or made small; both are kept on this device. It is not on the pages where
 * somebody may need help quickly (see shell.js).
 */

import { t } from "../i18n.js";
import { companion, petSvg } from "./pets.js";
import { attachCompanionReactions, loadDockPrefs, saveDockPrefs, snapCorner } from "./pet-moods.js";

const LANTERN = '<svg viewBox="0 0 24 28" aria-hidden="true" focusable="false"><circle cx="12" cy="15" r="10" fill="#ffda82" opacity="0.28"/><path d="M9 5h6M12 3v2M8 8h8l1.2 11a2 2 0 0 1-2 2.2H8.8a2 2 0 0 1-2-2.2z" fill="none" stroke="#e8b86d" stroke-width="1.6" stroke-linejoin="round"/><circle cx="12" cy="14.5" r="3" fill="#ffe7a3"/></svg>';
const CHEVRON = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8l4 4 4-4"/></svg>';
const DRAG_PX = 7; // less is a press
const store = () => {
  try {
    return localStorage;
  } catch {
    return null; // storage blocked: this page only
  }
};

/** @param onPress the assistant's opener · @param plain true on the public pages: always the dog */
export function mountDock({ onPress, plain = false }) {
  let prefs = loadDockPrefs(store()), drag = null, dragged = false;
  const dock = document.createElement("div");
  dock.className = "pet-dock";
  dock.innerHTML = `<span class="sr-only" aria-live="polite" data-dock-live></span>
    <div class="pet-dock-anchor">
      <button type="button" class="pet-dock-collapse">${CHEVRON}</button>
      <button type="button" class="pet-dock-btn" aria-expanded="false">
        <span class="pet-dock-ring" aria-hidden="true"></span><span class="pet-dock-art"></span>
        <span class="pet-dock-lantern" aria-hidden="true">${LANTERN}</span>
        <span class="pet-dock-fx" aria-hidden="true"><span class="fx-dots">…</span><span class="fx-zzz">z z</span><span class="fx-hearts">♥ ♥</span><span class="fx-sparkles">✦ ✦</span><span class="fx-dizzy">◎</span></span>
      </button>
    </div>`;
  const button = dock.querySelector(".pet-dock-btn"), small = dock.querySelector(".pet-dock-collapse"), art = dock.querySelector(".pet-dock-art");

  function place() {
    dock.dataset.corner = document.body.dataset.dockCorner = prefs.corner;
    dock.dataset.collapsed = String(prefs.collapsed);
    small.setAttribute("aria-pressed", String(prefs.collapsed));
  }
  const keep = (change) => {
    prefs = saveDockPrefs(store(), { ...prefs, ...change });
    place();
  };
  function draw() {
    const { pet, name, collar } = plain ? { pet: "dog", name: "", collar: "green" } : companion();
    art.innerHTML = petSvg(pet, { collar, className: "pet-dock-svg" });
    button.setAttribute("aria-label", name ? `${name}: ${t("Open the assistant")}` : "Open the assistant");
    small.setAttribute("aria-label", "Make the companion smaller");
  }

  button.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    button.setPointerCapture(event.pointerId); // from the start: a quick drag leaves the button in one step
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
  });
  button.addEventListener("pointermove", (event) => {
    if (event.pointerId !== drag?.id) return;
    const x = event.clientX - drag.x, y = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(x, y) > DRAG_PX) {
      drag.moved = true;
      dock.classList.add("is-dragging");
    }
    if (drag.moved) dock.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
  });
  function drop(event) {
    if (event.pointerId !== drag?.id) return;
    dragged = drag.moved;
    drag = null;
    dock.classList.remove("is-dragging");
    dock.style.transform = "";
    if (dragged && event.type === "pointerup") keep({ corner: snapCorner(event.clientX, event.clientY, innerWidth, innerHeight) });
    setTimeout(() => (dragged = false), 60); // the click that ends a drag opens nothing
  }
  for (const over of ["pointerup", "pointercancel"]) button.addEventListener(over, drop);
  button.addEventListener("click", () => {
    if (dragged) return;
    if (prefs.collapsed) keep({ collapsed: false });
    onPress(button);
  });
  small.addEventListener("click", () => keep({ collapsed: !prefs.collapsed }));

  draw();
  place();
  document.body.append(dock);
  attachCompanionReactions({ host: dock, petContainer: art, liveNode: dock.querySelector("[data-dock-live]") });
  for (const change of ["vigilia:pet", "vigilia:language"]) addEventListener(change, draw);
  addEventListener("storage", ({ key }) => key === "vigiliaCompanion" && draw());
  return button;
}
