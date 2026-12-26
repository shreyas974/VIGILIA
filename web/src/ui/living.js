/**
 * The street on a signed-in page, kept in step with what is known (companion/readings.js), with how the
 * companion looks and with what it is doing. The page only says which place it shows.
 */
import { sceneFeeling, sceneMood } from "../companion/mood.js";
import { forScene, readings } from "../companion/readings.js";
import { PETS } from "../three/pet-assets.js";
import { STREET } from "../three/street-assets.js";
import { companion, companionLook } from "./pets.js";
import { mountScene } from "./scene.js";

/** The large files of the street and of an animal, to fetch them while the scene's code is still coming. */
export const sceneFiles = (kind = companion().pet) => [STREET.mesh, STREET.way, (PETS[kind] ?? PETS.dog).model];

/**
 * @param page a key of STOPS in three/places.js · sections of the overview instead, one for each stop
 * @param band, room, from, entered, touched see three/command.js · opened(scene), closed() each time it has started or stopped
 */
export function mountStreet(host, { page, sections, band, room, from, entered, touched, opened, closed } = {}) {
  let mood = null, last = null;
  const street = mountScene(host, {
    name: "command",
    files: sceneFiles,
    real: true,
    async open(host, options) {
      const { openCommand } = await import("../three/command.js");
      return openCommand(host, { ...options, page, sections, band, state: { ...forScene(), last }, pet: companionLook(), room, from: from?.() ?? null, entered, touched });
    },
    opened(scene) {
      scene.set({ state: { ...forScene(), last } }); // what arrived while it was loading
      scene.mood(mood);
      opened?.(scene);
    },
    closed,
  });
  readings.on((now) => street.scene?.set({ state: forScene(now) }));
  addEventListener("vigilia:pet", () => {
    const { scene } = street;
    scene?.world.wear(companionLook()).then(() => scene.mood(mood)); // the new one goes on with what the old one did
  });
  document.addEventListener("vigilia:guide-state", ({ detail }) => {
    mood = sceneMood(detail);
    street.scene?.mood(mood);
  });
  addEventListener("vigilia:pet-mood", ({ detail }) => street.scene?.feel(sceneFeeling(detail)));
  // it looks where somebody types; what they type is never read
  document.addEventListener("input", ({ target }) => {
    if (!(target instanceof HTMLElement) || !target.matches("input, textarea")) return;
    const box = target.getBoundingClientRect();
    street.scene?.regard(box.left + box.width / 2, box.top + box.height / 2);
  }, { passive: true });
  return {
    get scene() {
      return street.scene;
    },
    hold: street.hold,
    /** How far the last saved walk went (0 to 4), or null. */
    lastWalk(level) {
      last = level;
      street.scene?.set({ state: { last } });
    },
  };
}
