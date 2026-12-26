/**
 * The pages at VIGILIA's door (log in, sign up, reset, verify, email links, "not found"): the theme and
 * language switches, and the end of the street behind the form with this device's companion in it.
 */
import { mountScene } from "./scene.js";
import { mountThemeSwitch } from "./theme.js";
import { startCursorEffects } from "./cursor.js";
import { sceneFiles } from "./living.js";
import { companionLook } from "./pets.js";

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
    files: sceneFiles,
    async open(host, options) {
      const { openGate } = await import("../three/gate.js");
      return openGate(host, { ...options, place: now, card: () => document.querySelector(".gate-card"), pet: companionLook() });
    },
    opened(next) {
      gate = next;
    },
  });
  // The companion knows which field somebody is in, never what they type there.
  document.addEventListener("focusin", ({ target }) => gate?.typing(fieldKind(target), target));
  document.addEventListener("focusout", ({ relatedTarget }) => relatedTarget || gate?.typing(null));
  return {
    /** The street moves to another of these pages. */
    go(next) {
      now = next;
      gate?.go(next);
    },
    mood: (next, ms) => gate?.mood(next, ms),
  };
}
