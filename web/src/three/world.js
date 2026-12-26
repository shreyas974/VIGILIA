/**
 * Opens the street in an element of a page: loads it, puts the companion in it, and moves the camera
 * between places. Pages only say where to look and what is true ("lamp 2 is lit", "it rains"); they never
 * touch three.js themselves.
 */
import { PerspectiveCamera, Ray, Scene, Vector3 } from "/vendor/three/three.js";
import { createFinish } from "./finish.js";
import { groundAt } from "./ground.js";
import { createLight } from "./light.js";
import { PETS } from "./pet-assets.js";
import { createPet } from "./pet.js";
import { motionAllowed } from "./quality.js";
import { createStage } from "./stage.js";
import { createStreet, fetchStreet } from "./street.js";

const ease = (x) => x * x * (3 - 2 * x);
/** A pose as ten numbers: where the camera is, what it looks at, how wide it sees, how far the picture is moved, and how far the camera opens. */
const FOV = 6, X = 7, Y = 8, OPEN = 9, SIZE = 10;
/** Seconds the camera takes to settle, and while it follows a flight. */
const SETTLE = 0.62, FLYING = 0.24;

/** The animal somebody chose, or the dog while that one has no realistic model yet. */
export const petKind = (kind) => (kind in PETS ? kind : "dog");

/**
 * @param host element for the canvas · places { name: pose or { wide: pose, tall: pose } }
 *   pose: { from [x, y, z], to [x, y, z], fov, shift [x, y], shade } (shift moves the picture, in parts of its size;
 *   shade: how much more light the camera lets in there by day, 1 in the sun)
 * @param start the first place · pet { kind, coat, collar } or null · when a Date · weather see light.js, or null
 * @param split below this width for one of height a picture is "tall"
 * @param room(name) the part of the host that nothing covers at that place, { x, y, w, h } in its pixels, or
 *   null. A pose with `fit`, a list of points, is moved to its middle, and seen from as wide an angle as they
 *   need to be in it.
 * @param lane metres to the right of the middle of the road where the camera goes on long ways, clear of everything
 * @param built(api) called when everything stands, before the first picture is drawn
 */
export async function openStreet(host, { places, start, lane = null, split = 0.95, pet: who = null, room, when = new Date(), weather = null, most, built, onProgress, onReady, onLost } = {}) {
  const scene = new Scene(), camera = new PerspectiveCamera(40, 1, 0.1, 600), light = createLight();
  let street = null, pet = null, finish = null, tick = null, open = false, shown = false, ended = false, goal = start, blend = null, flight = null, speed = 0, eyesUntil = 0, wearing = 0, rooms = {}, lips = null;
  const pose = new Float64Array(SIZE), rate = new Float64Array(SIZE), aim = new Float64Array(SIZE), other = new Float64Array(SIZE);
  const sway = new Vector3(), look = new Vector3(), eyes = new Vector3(), at = new Vector3(), pointer = { x: 0, y: 0, sx: 0, sy: 0 }, ray = new Ray();
  light.set({ when, weather });

  const tall = () => stage.size.width / stage.size.height < split;
  function read(name, out) {
    const place = places[name], p = (tall() ? place.tall : place.wide) ?? place.wide ?? place;
    out.set(p.from, 0);
    out.set(p.to, 3);
    out[FOV] = p.fov ?? 40;
    [out[X], out[Y]] = p.shift ?? [0, 0];
    out[OPEN] = Math.log2(place.shade ?? 1);
    if (p.fit && room) fitInto(p, out, (rooms[name] ??= room(name) ?? {}));
    return out;
  }
  function fitInto({ from, to, fit, most: widest = 78 }, out, free) {
    if (!free.w) return;
    const { width, height } = stage.size, [fx, fy, fz] = to.map((v, i) => v - from[i]), far = Math.hypot(fx, fy, fz), flat = Math.hypot(fx, fz);
    let left = Infinity, right = -Infinity, low = Infinity, high = -Infinity;
    for (const point of fit) {
      const [x, y, z] = point.map((v, i) => v - from[i]), depth = (x * fx + y * fy + z * fz) / far;
      const across = (z * fx - x * fz) / flat / depth, up = (y * flat * flat - fy * (x * fx + z * fz)) / (flat * far) / depth;
      left = Math.min(left, across);
      right = Math.max(right, across);
      low = Math.min(low, up);
      high = Math.max(high, up);
    }
    const least = height / 2 / Math.tan((widest * Math.PI) / 360); // so that nothing is pulled out of shape
    const scale = Math.max(least, Math.min(height / 2 / Math.tan((out[FOV] * Math.PI) / 360), free.w / (right - left), free.h / (high - low))); // pixels for one metre, one metre away
    out[FOV] = (Math.atan(height / 2 / scale) * 360) / Math.PI;
    out[X] = (free.x + free.w / 2 - width / 2 - ((left + right) / 2) * scale) / width;
    out[Y] = (free.y + free.h / 2 - height / 2 + ((low + high) / 2) * scale) / height;
  }
  /** Part of the way from one pose to another. A long one leads over the middle of the road, not through what stands beside it. */
  function mix(a, b, t, out) {
    const far = Math.hypot(b[0] - a[0], b[2] - a[2]), over = lane === null ? 0 : ease(Math.min(1, Math.max(0, (far - 8) / 10))) * (1 - (2 * t - 1) ** 4);
    for (let i = 0; i < SIZE; i += 1) out[i] = a[i] + (b[i] - a[i]) * t;
    out[0] += (lane - out[0]) * over;
  }
  function target(step) {
    read(goal, aim);
    if (blend) mix(aim, read(blend.to, other), ease(blend.share), aim);
    if (!flight) return;
    flight.share = Math.min(1, flight.share + step / flight.seconds);
    mix(flight.from, aim, ease(flight.share), aim);
    if (flight.share === 1) flight = null;
  }
  /** A critically damped spring: it starts softly, is quick on the way, and never goes past the goal. */
  function settle(step) {
    const w = 2 / (flight ? FLYING : SETTLE), x = w * step, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    for (let i = 0; i < SIZE; i += 1) {
      const change = pose[i] - aim[i], push = (rate[i] + w * change) * step;
      rate[i] = (rate[i] - w * push) * e;
      pose[i] = aim[i] + (change + push) * e;
    }
  }
  function apply(moving) {
    const { width, height } = stage.size;
    camera.position.set(pose[0], pose[1], pose[2]);
    look.set(pose[3], pose[4], pose[5]);
    camera.lookAt(look);
    if (moving) {
      const near = Math.min(1, camera.position.distanceTo(look) / 6);
      camera.updateMatrixWorld();
      camera.position.add(sway.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(pointer.sx * 0.16 * near)).add(sway.set(0, pointer.sy * -0.07 * near, 0));
    }
    camera.position.y = Math.max(camera.position.y, groundAt(camera.position.x, camera.position.z) + 0.22);
    camera.lookAt(look);
    camera.fov = pose[FOV];
    camera.aspect = width / height;
    camera.setViewOffset(width, height, -pose[X] * width, -pose[Y] * height, width, height);
    camera.updateMatrixWorld();
    light.open(2 ** pose[OPEN]);
  }

  const stage = createStage(host, {
    most,
    lost: () => onLost?.("lost"),
    lower: () => onLost?.("slower"),
    frame({ dt, step }) {
      if (!open || ended) return false;
      target(dt ? step : Infinity);
      if (dt) {
        settle(step);
        speed = Math.hypot(rate[0], rate[1], rate[2]);
        pointer.sx += (pointer.x - pointer.sx) * (1 - Math.exp(-step * 2.5));
        pointer.sy += (pointer.y - pointer.sy) * (1 - Math.exp(-step * 2.5));
      } else {
        pose.set(aim);
        rate.fill(0);
        speed = 0;
      }
      apply(dt > 0);
      tick?.({ dt, step, camera });
      const { renderer } = stage;
      street.update(dt, !dt);
      street.prepare(camera, api.apart);
      if (pet) {
        pet.update(dt);
        pet.light(renderer);
      }
      if (finish) finish.render(scene, camera);
      else renderer.render(scene, camera);
      if (!shown) {
        shown = true;
        onReady?.(api);
        if (stage.settings.fine) street.sharpen().then(() => stage.ask());
      }
      return false;
    },
  });
  if (!stage) return null;
  const { renderer, settings } = stage, direct = !settings.finish;
  const makePet = ({ kind, coat, collar }) => createPet(petKind(kind), {
    street, light, ground: groundAt, coat, collar, direct, shells: settings.shells, haze: settings.haze, shadow: settings.shadow, large: Boolean(settings.fine),
  });

  const api = {
    stage,
    scene,
    camera,
    light,
    /** Things that glass and paint do not mirror: the companion and what the pages add. */
    apart: [],
    get street() {
      return street;
    },
    get pet() {
      return pet;
    },
    /** How fast the camera moves, in metres a second. */
    get travel() {
      return speed;
    },
    /** How far the camera still has to go, in metres. */
    get way() {
      return Math.hypot(pose[0] - aim[0], pose[1] - aim[1], pose[2] - aim[2]);
    },
    /** The free part of the host has changed. */
    measure() {
      rooms = {};
      stage.ask();
    },
    /** Go to a place, or part of the way to a second one (share 0 to 1). */
    go(name, to = null, share = 0) {
      if (!places[name]) return;
      goal = name;
      blend = to && places[to] && share > 0.001 ? { to, share: Math.min(1, share) } : null;
      flight = null;
      stage.ask();
    },
    /** Go to a place in this many seconds, starting and arriving softly. */
    fly(name, seconds) {
      api.go(name);
      flight = { from: Float64Array.from(pose), share: 0, seconds };
    },
    get flying() {
      return Boolean(flight);
    },
    /** Be there now, without the way. */
    jump() {
      flight = null;
      target(0);
      pose.set(aim);
      rate.fill(0);
      stage.ask();
    },
    each(fn) {
      tick = fn;
    },
    point(x, y) {
      pointer.x = x;
      pointer.y = y;
    },
    /** The companion looks at this place on the picture (pixels of the host) for a few seconds. */
    regard(x, y) {
      if (!pet) return;
      pet.head(at);
      const far = camera.position.distanceTo(at) * 0.6;
      eyes.set((x / stage.size.width) * 2 - 1, 1 - (y / stage.size.height) * 2, 0.5).unproject(camera).sub(camera.position).normalize().multiplyScalar(far).add(camera.position);
      eyesUntil = performance.now() + 3500;
      stage.ask();
    },
    /** What it looks at because of regard(), or null. */
    get eyes() {
      return performance.now() < eyesUntil ? eyes : null;
    },
    /** Its lips say this (companion/mouth.js); null when nobody speaks. */
    say(next) {
      lips = next;
      if (next) pet?.speak(next.timeline, () => next.at(), next.loud && (() => next.loud()));
      else pet?.quiet();
      stage.ask();
    },
    /** Where a point of the scene is on the page, in pixels of the host; `front` is false behind the camera. */
    spot(point, out = {}) {
      const v = at.copy(point).project(camera);
      out.x = (v.x * 0.5 + 0.5) * stage.size.width;
      out.y = (0.5 - v.y * 0.5) * stage.size.height;
      out.front = v.z < 1;
      return out;
    },
    /** Which part of the companion is under a place on the page: "head", "body" or null. */
    touched(x, y) {
      if (!pet) return null;
      ray.origin.copy(camera.position);
      ray.direction.set((x / stage.size.width) * 2 - 1, 1 - (y / stage.size.height) * 2, 0.5).unproject(camera).sub(camera.position).normalize();
      return pet.touched(ray);
    },
    ask: () => stage.ask(),
    /** Another hour or other weather. */
    set(next) {
      light.set(next);
      street?.changed();
      stage.ask();
    },
    /** Another animal, another coat or another collar. */
    async wear(next) {
      const turn = (wearing += 1);
      if (pet && pet.kind === petKind(next.kind) && (!next.coat || next.coat === pet.coat || !pet.coats.includes(next.coat))) {
        if (next.collar) pet.collar(next.collar);
        return stage.ask();
      }
      const made = await makePet(next), before = pet;
      if (turn !== wearing || ended) return made.dispose(); // somebody has already chosen another one
      if (before) {
        made.place(before.root.position, before.root.rotation.y);
        before.dispose();
      }
      scene.add(made.root);
      pet = made;
      api.apart = [made.root, ...api.apart.filter((o) => o !== before?.root)];
      api.say(lips);
    },
    dispose() {
      if (ended) return;
      ended = true;
      pet?.dispose();
      street?.dispose();
      finish?.dispose();
      stage.dispose();
    },
  };

  const files = await fetchStreet(onProgress);
  if (ended) return null;
  street = await createStreet(scene, files, { light, renderer, settings, direct });
  if (!direct) finish = createFinish(renderer, light, { samples: settings.finish });
  if (who) await api.wear(who);
  stage.resized = () => api.measure();
  stage.start();
  await built?.(api);
  if (ended) return null;
  api.jump();
  apply(false);
  street.prepare(camera, api.apart); // the reflections first: they need the simple materials
  await renderer.compileAsync(scene, camera);
  if (ended) return null;
  open = true;
  stage.ask();
  return api;
}

export { motionAllowed };
