/**
 * The dog that is the face of the assistant: it sits by the tea stall of the model street and shows what the
 * assistant is doing just now. It decides nothing, and everything it shows is also written beside it.
 */
import { Ray, Vector3 } from "/vendor/three/three.js";
import { groundAt } from "./ground.js";
import { createPet } from "./pet.js";
import { P } from "./places.js";
import { motionAllowed } from "./quality.js";
import { openStreet } from "./world.js";

const X = -3.05, Y = 24.35;
const PLACES = Object.freeze({
  dog: Object.freeze({
    shade: 2.8,
    wide: Object.freeze({ from: P(-2.1, 23.25, 0.82), to: P(-3.05, 24.35, 0.5), fov: 23 }),
    tall: Object.freeze({ from: P(-2.1, 23.25, 0.82), to: P(-3.05, 24.35, 0.48), fov: 28 }),
  }),
});

/** @param level () => how loud the voice is just now, 0 to 1 */
export async function openCompanion(host, { when, level, onReady, onLost }) {
  let pet = null, state = "idle", stroked = 0;
  const eyes = new Vector3(), ray = new Ray(), z = -Y, ground = groundAt(X, z);
  const world = await openStreet(host, {
    places: PLACES, start: "dog", when, most: "high", onReady, onLost,
    async built(api) {
      const { settings, renderer } = api.stage;
      pet = await createPet("dog", {
        street: api.street, light: api.light, ground: groundAt, coat: "fawn", direct: !settings.finish,
        shells: settings.shells, haze: settings.haze, shadow: settings.shadow, large: Boolean(settings.fine),
      });
      const { from } = PLACES.dog.wide;
      pet.place(eyes.set(X, ground, z), Math.atan2(from[0] - X, from[2] - z) - 0.62);
      api.scene.add(pet.root);
      api.apart.push(pet.root);
      api.each(({ dt, camera }) => {
        pet.look(eyes.copy(camera.position));
        pet.update(dt);
        pet.light(renderer);
      });
    },
  });
  if (!world) {
    pet?.dispose();
    return null;
  }
  /** Strokes: only for fun, and only where the pointer really touches it. */
  function touch({ clientX, clientY }) {
    const box = host.getBoundingClientRect(), { camera } = world;
    ray.origin.copy(camera.position);
    ray.direction.set(((clientX - box.left) / box.width) * 2 - 1, 1 - ((clientY - box.top) / box.height) * 2, 0.5).unproject(camera).sub(camera.position).normalize();
    if (state !== "idle" || !motionAllowed() || !pet.touched(ray)) return;
    pet.set("petted");
    clearTimeout(stroked);
    stroked = setTimeout(() => pet.set(state), 1800);
  }
  host.addEventListener("click", touch);

  return {
    world,
    /** @param next a key of STATES in pet.js */
    show(next) {
      if (next === state) return;
      clearTimeout(stroked);
      state = next;
      pet.set(next);
      if (next === "speaking") pet.loud(level);
      else pet.quiet();
      world.ask();
    },
    greet() {
      if (state === "idle" && motionAllowed()) pet.set("greeting", { once: true });
    },
    dispose() {
      clearTimeout(stroked);
      host.removeEventListener("click", touch);
      pet.dispose();
      world.dispose();
    },
  };
}
