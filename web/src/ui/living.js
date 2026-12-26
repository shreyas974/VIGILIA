/**
 * The harbour on a signed-in page, kept in step with what is known (companion/readings.js), with how the
 * companion looks and with what it is doing. The page only says which place it shows.
 */
import { sceneFeeling, sceneMood } from "../companion/mood.js";
import { forScene, readings } from "../companion/readings.js";
import { companion, keeperLook } from "./pets.js";
import { mountScene } from "./scene.js";

/**
 * @param page a key of VIEWS in three/places.js, or "command" for the overview
 * @param room, touched, track see three/command.js · opened(scene), closed() each time it has started or stopped
 */
export function mountHarbour(host, { page = "command", room, touched, track, opened, closed } = {}) {
  let mood = null;
  const harbour = mountScene(host, {
    name: "command",
    models: () => ["harbour", "motion", "dashboard", companion().pet],
    real: true,
    async open(host, options) {
      const { openCommand } = await import("../three/command.js");
      return openCommand(host, { ...options, page, state: forScene(), keeper: keeperLook(), room, touched, track });
    },
    opened(scene) {
      scene.set({ state: forScene() }); // what arrived while it was loading
      scene.mood(mood);
      opened?.(scene);
    },
    closed,
  });
  readings.on((now) => harbour.scene?.set({ state: forScene(now) }));
  addEventListener("vigilia:pet", () => {
    const { scene } = harbour;
    scene?.world.wear(keeperLook()).then(() => scene.mood(mood)); // the new one goes on with what the old one did
  });
  document.addEventListener("vigilia:guide-state", ({ detail }) => {
    mood = sceneMood(detail);
    harbour.scene?.mood(mood);
  });
  addEventListener("vigilia:pet-mood", ({ detail }) => harbour.scene?.feel(sceneFeeling(detail)));
  // it looks where somebody types; what they type is never read
  document.addEventListener("input", ({ target }) => {
    if (!(target instanceof HTMLElement) || !target.matches("input, textarea")) return;
    const box = target.getBoundingClientRect();
    harbour.scene?.regard(box.left + box.width / 2, box.top + box.height / 2);
  }, { passive: true });
  return harbour;
}
