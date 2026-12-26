/**
 * The end of the street behind the log-in, sign-up, reset and verify pages and the "not found" page: one
 * place for each. Between log in, sign up and reset the camera glides, because those change without loading
 * again. The companion says hello, looks at the form while somebody types, and shuts its eyes for a password.
 */
import { createEscort } from "./escort.js";
import { freeRoom } from "./follow.js";
import { GATES } from "./places.js";
import { motionAllowed } from "./quality.js";
import { watchTouch } from "./touch.js";
import { openStreet } from "./world.js";

/** @param card() the form that covers part of the window just now · room() the part it leaves free, when that is known */
export async function openGate(host, { place, card, room = () => freeRoom(card().parentElement, card()), when, weather = null, pet, most, onProgress, onReady, onLost }) {
  let now = place, escort = null, calm = 0;
  const world = await openStreet(host, {
    places: GATES, start: place, pet, when, weather: weather?.sky ?? null, most, onProgress, onReady, onLost,
    room,
    async built(api) {
      escort = createEscort(api);
      api.each(() => escort.tick());
    },
  });
  if (!world) return null;
  escort.begin(GATES[place]);
  const unwatch = watchTouch(world, { touched: () => escort.once("petted") });

  const gate = {
    world,
    /** Another of these pages, without loading it again. */
    go(next) {
      if (!GATES[next] || next === now) return;
      now = next;
      clearTimeout(calm);
      world.pet?.privacy(false);
      world.measure();
      escort.to(GATES[next], 2);
      escort.mood = null;
      if (motionAllowed()) world.fly(next, 2);
      else {
        world.go(next);
        world.jump();
      }
    },
    /** A key of STATES in pet.js, or null for the page's own; with `ms` only for that long. */
    mood(next, ms = 0) {
      clearTimeout(calm);
      escort.mood = next;
      if (ms) calm = setTimeout(() => gate.mood(null), ms);
    },
    /** What somebody is typing in: "text" (it looks at that field), "secret" (eyes shut) or null. */
    typing(kind, field) {
      world.pet?.privacy(kind === "secret");
      if (kind === "text" && field) {
        const box = field.getBoundingClientRect();
        world.regard(box.left + box.width / 2, box.top + box.height / 2);
      }
      world.ask();
    },
    set({ when: moment, weather: next }) {
      if (next !== undefined) weather = next;
      if (moment) when = moment;
      world.set({ when, weather: weather?.sky ?? null });
    },
    dispose() {
      clearTimeout(calm);
      unwatch();
      world.dispose();
    },
  };
  return gate;
}
