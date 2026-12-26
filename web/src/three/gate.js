/**
 * The harbour behind the log-in, sign-up, reset and verify pages and the "not found" page: one place for
 * each. Between log in, sign up and reset the camera glides, because those change without loading again.
 * The keeper greets, looks at the form while someone types, and shuts its eyes for a password.
 */
import { Vector3 } from "/vendor/three/three.js";
import { motionAllowed } from "./quality.js";
import { PORCH, createPatrol } from "./patrol.js";
import { ADRIFT, FLOAT, GATES, STAND } from "./places.js";
import { openHarbour } from "./world.js";

export async function openGate(host, { place, when, weather = null, keeper: who, most, onProgress, onReady, onLost }) {
  let ready = false, now = place, patrol = null, mood = null;
  const world = await openHarbour(host, {
    places: GATES, start: place, keeper: who, mark: place === "lost" ? ADRIFT : FLOAT, air: { when, weather: weather?.sky ?? null, tide: weather?.tide?.now ?? 0 }, most, onProgress, onLost,
    onReady(api) {
      ready = true;
      onReady?.(api);
    },
  });
  if (!world) return null;
  const { harbour, keeper } = world;
  const stand = new Vector3().fromArray(STAND), porch = new Vector3().fromArray(PORCH), gallery = harbour.anchors.Gallery.at.clone().add(new Vector3(-0.35, 0, 1.22));
  const spots = { login: [stand, 0.05], signup: [porch, 0.05], reset: [gallery, -0.35], verify: [gallery, -0.35], lost: [stand, -0.4] };
  const form = new Vector3();
  patrol = createPatrol(world);
  const react = () => keeper?.set(mood ?? (now === "lost" ? "guiding" : now === "verify" ? "listening" : "idle"));
  keeper?.place(...spots[place]);

  let greeted = false;
  world.each(() => {
    patrol.tick();
    const dark = harbour.air.uniforms.uNight.value;
    for (let i = 0; i < 5; i += 1) harbour.level.lamps[i] = 0.08 + 0.92 * Math.min(1, dark * 1.6);
    if (ready && !greeted && world.travel < 0.4) {
      greeted = true;
      if (!mood && ["login", "signup"].includes(now)) keeper?.set("greeting");
      else react();
    }
  });

  const fine = matchMedia("(pointer: fine)");
  const onMove = (event) => {
    if (fine.matches && motionAllowed()) world.point((event.clientX / innerWidth) * 2 - 1, (event.clientY / innerHeight) * 2 - 1);
  };
  addEventListener("pointermove", onMove, { passive: true });

  let calm = 0;
  const gate = {
    world,
    /** Another of these pages, without loading it again. */
    go(next) {
      if (!GATES[next]) return;
      const [position, yaw] = spots[next];
      now = next;
      mood = null;
      world.go(next);
      if (keeper && keeper.root.position.distanceTo(position) > 0.1) patrol.appear(position, yaw, () => (greeted = false));
      react();
    },
    /** A key of STATES in keeper.js, or null for the page's own; with `ms` only for that long. */
    mood(next, ms = 0) {
      clearTimeout(calm);
      mood = next;
      react();
      world.ask();
      if (ms) calm = setTimeout(() => gate.mood(null), ms);
    },
    /** What the visitor is typing: "text" (it looks towards the form), "secret" (eyes shut) or null. */
    typing(kind) {
      const { camera } = world, beside = camera.aspect > 0.95; // the form is to the right, or below on a phone
      patrol.gaze = kind === "text" ? form.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(beside ? 5 : 0).add(camera.position).setY(camera.position.y - (beside ? 0.6 : 3)) : null;
      keeper?.privacy(kind === "secret");
      world.ask();
    },
    set({ when: moment, weather: next }) {
      if (next !== undefined) weather = next;
      if (moment) when = moment;
      world.setAir({ when, weather: weather?.sky ?? null, tide: weather?.tide?.now ?? 0 });
    },
    dispose() {
      clearTimeout(calm);
      removeEventListener("pointermove", onMove);
      world.dispose();
    },
  };
  return gate;
}
