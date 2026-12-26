/**
 * Opens the harbour in an element of a page: loads the models, places the keeper, and moves the camera
 * between places. Pages only say where to look and what is true ("lamp 2 is lit", "the water is at
 * +0.4 m"); they never touch three.js themselves.
 */
import { PerspectiveCamera, Scene, Vector3 } from "/vendor/three/three.js";
import { createHarbour } from "./harbour.js";
import { createKeeper } from "./keeper.js";
import { fetchModels, loadModel } from "./loader.js";
import { createMark } from "./mark.js";
import { motionAllowed } from "./quality.js";
import { createStage } from "./stage.js";

const ease = (x) => x * x * (3 - 2 * x);

/**
 * @param host element for the canvas · places { name: { wide: pose, tall: pose } }
 *   pose: { from [x, y, z], to [x, y, z], fov, shift [x, y] } (shift moves the picture, in parts of its size)
 * @param start the first place · keeper { kind, collar } or null · air what setAir() takes
 * @param mark { wide: [x, z], tall: [x, z], size } to let the V float there
 * @param split below this width for one of height a picture is "tall"
 * @param room(name) the part of the host that nothing covers at that place, { x, y, w, h } in its pixels, or
 *   null. A pose with `fit`, a list of points, is moved to its middle, and seen from as wide an angle as they
 *   need to be in it.
 */
export async function openHarbour(host, { places, start, split = 0.95, keeper: who = null, mark: float = null, room, air, most, onProgress, onReady, onLost } = {}) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(40, 1, 0.1, 900);
  let harbour = null, keeper = null, tick = null, shown = false, goal = start, blend = null, speed = 0, eyesUntil = 0, wearing = 0, rooms = {}, lips = null;
  const pose = { from: new Vector3(), to: new Vector3(), fov: 40, x: 0, y: 0 };
  const aim = { from: new Vector3(), to: new Vector3(), fov: 40, x: 0, y: 0 };
  const flame = new Vector3(), sway = new Vector3(), eyes = new Vector3(), pointer = { x: 0, y: 0, sx: 0, sy: 0 };

  const tall = () => stage.size.width / stage.size.height < split;
  const read = (name, out) => {
    const p = places[name][tall() ? "tall" : "wide"] ?? places[name].wide;
    out.from.fromArray(p.from);
    out.to.fromArray(p.to);
    out.fov = p.fov ?? 40;
    [out.x, out.y] = p.shift ?? [0, 0];
    if (p.fit && room) fitInto(p, out, (rooms[name] ??= room(name) ?? {}));
    return out;
  };
  function fitInto({ from, to, fit }, out, free) {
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
    const scale = Math.min(height / 2 / Math.tan((out.fov * Math.PI) / 360), free.w / (right - left), free.h / (high - low)); // pixels for one metre, one metre away
    out.fov = (Math.atan(height / 2 / scale) * 360) / Math.PI;
    out.x = (free.x + free.w / 2 - width / 2 - ((left + right) / 2) * scale) / width;
    out.y = (free.y + free.h / 2 - height / 2 + ((low + high) / 2) * scale) / height;
  }
  const other = { from: new Vector3(), to: new Vector3(), fov: 40, x: 0, y: 0 };
  function target() {
    read(goal, aim);
    if (blend) {
      read(blend.to, other);
      const t = ease(blend.share);
      aim.from.lerp(other.from, t);
      aim.to.lerp(other.to, t);
      for (const k of ["fov", "x", "y"]) aim[k] += (other[k] - aim[k]) * t;
    }
    return aim;
  }
  function apply(moving) {
    const { width, height } = stage.size;
    sway.set(0, 0, 0);
    if (moving) sway.set(pointer.sx * 0.5, pointer.sy * -0.22, 0);
    camera.position.copy(pose.from).add(sway);
    const floor = (harbour?.tide ?? 0) + 0.45;
    if (camera.position.y < floor) camera.position.y = floor;
    camera.lookAt(pose.to);
    camera.fov = pose.fov;
    camera.aspect = width / height;
    camera.setViewOffset(width, height, -pose.x * width, -pose.y * height, width, height);
    camera.updateMatrixWorld();
  }

  const stage = createStage(host, {
    most,
    lost: () => onLost?.("lost"),
    lower: () => onLost?.("slower"),
    frame({ dt, step }) {
      if (!harbour) return false;
      target();
      let far = 0;
      if (dt) {
        // a critically damped spring: quick to start, never past the goal
        const k = 1 - Math.exp(-step * 3.4);
        far = pose.from.distanceTo(aim.from) + pose.to.distanceTo(aim.to);
        pose.from.lerp(aim.from, k);
        pose.to.lerp(aim.to, k);
        for (const n of ["fov", "x", "y"]) pose[n] += (aim[n] - pose[n]) * k;
        pointer.sx += (pointer.x - pointer.sx) * (1 - Math.exp(-step * 2.5));
        pointer.sy += (pointer.y - pointer.sy) * (1 - Math.exp(-step * 2.5));
      } else {
        pose.from.copy(aim.from);
        pose.to.copy(aim.to);
        for (const n of ["fov", "x", "y"]) pose[n] = aim[n];
      }
      speed = far;
      apply(dt > 0);
      if (keeper) {
        keeper.update(dt);
        harbour.carry(keeper.flame(flame), api.lantern);
      }
      tick?.({ dt, step, camera });
      harbour.update(dt, camera);
      harbour.reflect(stage.renderer, camera);
      stage.renderer.render(scene, camera);
      if (!shown) {
        shown = true;
        onReady?.(api);
      }
      return false;
    },
  });
  if (!stage) return null;

  const api = {
    stage,
    scene,
    camera,
    lantern: 1,
    get harbour() {
      return harbour;
    },
    get keeper() {
      return keeper;
    },
    get travel() {
      return speed;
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
      stage.ask();
    },
    /** Start from another camera position, for example where the last page left off. */
    jump(from) {
      if (from) {
        pose.from.fromArray(from.from);
        pose.to.fromArray(from.to);
        Object.assign(pose, { fov: from.fov, x: from.x, y: from.y });
      } else {
        const t = target();
        pose.from.copy(t.from);
        pose.to.copy(t.to);
        Object.assign(pose, { fov: t.fov, x: t.x, y: t.y });
      }
      stage.ask();
    },
    pose: () => ({ from: pose.from.toArray(), to: pose.to.toArray(), fov: pose.fov, x: pose.x, y: pose.y }),
    each(fn) {
      tick = fn;
    },
    point(x, y) {
      pointer.x = x;
      pointer.y = y;
    },
    /** The keeper looks at this place on the picture (pixels of the host) for a few seconds. */
    regard(x, y) {
      if (!keeper) return;
      keeper.head(flame);
      const far = camera.position.distanceTo(flame) * 0.6;
      eyes.set((x / stage.size.width) * 2 - 1, 1 - (y / stage.size.height) * 2, 0.5).unproject(camera).sub(camera.position).normalize().multiplyScalar(far).add(camera.position);
      eyesUntil = performance.now() + 3500;
      stage.ask();
    },
    /** The keeper's lips say this (companion/mouth.js); null when nobody speaks. */
    say(next) {
      lips = next;
      if (next) keeper?.speak(next.timeline, () => next.at(), next.loud && (() => next.loud()));
      else keeper?.quiet();
      stage.ask();
    },
    /** What it looks at because of regard(), or null. */
    get eyes() {
      return performance.now() < eyesUntil ? eyes : null;
    },
    /** Where a point of the scene is on the page, in pixels of the host; `front` is false behind the camera. */
    spot(at, out = {}) {
      const v = sway.copy(at).project(camera);
      out.x = (v.x * 0.5 + 0.5) * stage.size.width;
      out.y = (0.5 - v.y * 0.5) * stage.size.height;
      out.front = v.z < 1;
      return out;
    },
    /** The point of the water under a place on the page, or null above the horizon. */
    water(x, y, out) {
      out.set((x / stage.size.width) * 2 - 1, 1 - (y / stage.size.height) * 2, 0.5).unproject(camera).sub(camera.position).normalize();
      if (out.y > -0.01) return null;
      return out.multiplyScalar(((harbour?.tide ?? 0) - camera.position.y) / out.y).add(camera.position);
    },
    ask: () => stage.ask(),
    setAir(next) {
      harbour?.setAir(next);
      stage.ask();
    },
    /** Another animal, or another scarf. */
    async wear({ kind, collar }) {
      const turn = (wearing += 1);
      if (keeper?.kind === kind) return keeper.collar(collar);
      const next = await createKeeper({ kind, collar, air: harbour.air }), before = keeper;
      if (turn !== wearing) return next.dispose(); // somebody has already chosen another one
      if (before) {
        next.root.position.copy(before.root.position);
        next.root.rotation.copy(before.root.rotation);
        next.root.scale.copy(before.root.scale);
        scene.remove(before.root);
        before.dispose();
      }
      scene.add(next.root);
      keeper = next;
      api.say(lips);
    },
    dispose() {
      harbour?.mark?.dispose();
      harbour?.dispose();
      keeper?.dispose();
      stage.dispose();
    },
  };

  const names = ["harbour", ...(who ? [who.kind, "motion"] : []), ...(float ? ["mark"] : [])];
  await fetchModels(names, onProgress);
  harbour = createHarbour(scene, await loadModel("harbour"), stage.settings, stage.renderer);
  harbour.setAir(air ?? { when: new Date() });
  if (who) {
    keeper = await createKeeper({ ...who, air: harbour.air });
    scene.add(keeper.root);
  }
  if (float) {
    const mark = (harbour.mark = await createMark({ air: harbour.air, size: float.size }));
    scene.add(mark.root);
    api.settle = () => {
      const [x, z] = float[tall() ? "tall" : "wide"] ?? float.wide;
      mark.root.position.set(x, 0, z);
    };
  }
  stage.resized = () => {
    api.settle?.();
    api.measure();
  };
  stage.start();
  api.jump();
  apply(false);
  harbour.update(0, camera);
  await stage.renderer.compileAsync(scene, camera);
  stage.ask();
  return api;
}

export { motionAllowed };
