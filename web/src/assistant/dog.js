/**
 * The dog in the assistant: a still picture at once, then the moving one if this device can draw it.
 * It is decoration. The words beside it say the same, so nothing waits for it and nothing depends on it.
 */
import { sceneTime } from "../ui/scene.js";

/** What the voice service is doing, and what the dog does then. */
const SHOWS = Object.freeze({ off: "idle", ready: "idle", listening: "listening", thinking: "thinking", speaking: "speaking" });

export function mountDog(host, { level }) {
  let dog = null, wanted = false, turn = 0, tries = 0, shows = "idle";
  function close() {
    wanted = false;
    turn += 1;
    host.classList.remove("is-live");
    dog?.dispose();
    dog = null;
  }
  async function open() {
    if (wanted || navigator.connection?.saveData) return;
    wanted = true;
    const mine = (turn += 1);
    try {
      const { openCompanion } = await import("../three/companion.js");
      if (mine !== turn) return;
      const next = await openCompanion(host, {
        when: sceneTime(),
        level,
        onReady: () => mine === turn && host.classList.add("is-live"),
        onLost(why) {
          if (mine !== turn) return;
          close();
          tries += 1;
          if (tries < 4) setTimeout(open, why === "slower" ? 60 : 1500); // again, lighter or after the graphics driver recovered
        },
      });
      if (mine !== turn) return next?.dispose(); // closed while it was loading
      dog = next;
      dog?.show(shows);
      if (tries === 0) dog?.greet();
    } catch (error) {
      console.warn("The dog did not load:", error?.message ?? error);
    }
  }
  return {
    open,
    close,
    set(state) {
      shows = SHOWS[state] ?? "idle";
      host.dataset.shows = shows;
      dog?.show(shows);
    },
  };
}
