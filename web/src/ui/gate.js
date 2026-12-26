/**
 * The pages at VIGILIA's door (log in, sign up, reset, verify, email links, "not found"): the theme and
 * language switches, and the harbour behind the form with this device's companion in it.
 */
import { mountScene } from "./scene.js";
import { mountThemeSwitch } from "./theme.js";
import { startCursorEffects } from "./cursor.js";
import { COLLARS, companion } from "./pets.js";

/** The kind of field in use: "secret" for passwords (also while they are shown), "text", or null. */
function fieldKind(el) {
  if (!(el instanceof HTMLInputElement) || ["checkbox", "submit", "button"].includes(el.type)) return null;
  return el.type === "password" || el.autocomplete.includes("password") ? "secret" : "text";
}

/** @param place a key of GATES in three/places.js */
export function mountGate(place) {
  let gate = null, now = place;
  mountThemeSwitch();
  startCursorEffects();
  mountScene(document.querySelector(".scene"), {
    name: "gate",
    models: () => ["harbour", "motion", "mark", companion().pet],
    async open(host, options) {
      const { openGate } = await import("../three/gate.js");
      const { pet, collar } = companion();
      return openGate(host, { ...options, place: now, keeper: { kind: pet, collar: COLLARS[collar][0] } });
    },
    opened(next) {
      gate = next;
    },
  });
  // The companion knows which field somebody is in, never what they type there.
  document.addEventListener("focusin", ({ target }) => gate?.typing(fieldKind(target)));
  document.addEventListener("focusout", ({ relatedTarget }) => relatedTarget || gate?.typing(null));
  return {
    /** The harbour moves to another of these pages. */
    go(next) {
      now = next;
      gate?.go(next);
    },
    mood: (next, ms) => gate?.mood(next, ms),
  };
}
