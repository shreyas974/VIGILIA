/**
 * The companion: the animal people chose, with real fur and a small lamp on its collar. The movements come
 * from Blender; gaze, eyelids, brows and mouth are moved here, on top of them, so the face can react at once.
 *
 * A state only shows what is true: pages call set("listening") while the microphone is on, and so on.
 */
import { AnimationMixer, Group, LoopOnce, LoopRepeat, Quaternion, Vector3 } from "/vendor/three/three.js";
import { fetchFile, readModel } from "./loader.js";
import { createPelt } from "./pelt.js";
import { PETS } from "./pet-assets.js";
import { loadPicture } from "./pictures.js";
import { createLit } from "./shade.js";

/** How each animal looks: colours of the eye (outer, inner), pupil in degrees by day and by night, slit 0–1, longest hair in metres; how fast it goes, walking and running. */
export const LOOKS = Object.freeze({
  dog: { iris: [[0.022, 0.010, 0.005], [0.078, 0.035, 0.014]], pupil: [27, 43], slit: 0, long: 0.02, grain: 15, pace: 1.25, run: 2.8, coats: ["fawn", "black", "cream"] },
});

/** clip: the movement · then: what follows a movement that plays once · look: how much it looks at you · the rest is the face, 0 to 1 */
export const STATES = Object.freeze({
  idle: { clip: "idle", smile: 0.5, look: 1 },
  greeting: { clip: "greet", then: "idle", smile: 1, brow: 0.4, look: 1 },
  listening: { clip: "listen", smile: 0.4, brow: 0.6, lids: 1.05, look: 1 },
  thinking: { clip: "think", smile: 0.3, brow: 0.35, look: 0, eyes: [-0.35, 0.3] },
  speaking: { clip: "talk", smile: 0.45, brow: 0.2, look: 0.9 },
  explaining: { clip: "explain", smile: 0.45, brow: 0.35, look: 0.4 },
  pointing: { clip: "point", smile: 0.35, brow: 0.2, look: 0 },
  guiding: { clip: "guide", smile: 0.9, look: 0.25 },
  walking: { clip: "walk", smile: 0.8, look: 0.25 },
  running: { clip: "run", smile: 1, look: 0.1 },
  reassuring: { clip: "reassure", smile: 0.6, brow: 0.55, lids: 0.86, look: 1 },
  warning: { clip: "warn", smile: 0, brow: 0.3, lids: 1.08, look: 0.6 },
  error: { clip: "error", frown: 0.6, brow: 1, lids: 0.9, look: 0.9 },
  sleeping: { clip: "sleep", smile: 0.4, lids: 0, look: 0 },
  celebrating: { clip: "cheer", then: "idle", smile: 1, brow: 0.3, look: 0.4 },
  petted: { clip: "petted", smile: 0.9, lids: 0.3, look: 0.2 },
  yawning: { clip: "yawn", then: "idle", smile: 0, lids: 0.3, look: 0 },
  resting: { clip: "rest", smile: 0.5, look: 1 },
});

/** Mouth shapes of speech: how far the chin drops (degrees) and how round and how wide the lips are. */
const SPEECH = { aa: [13, 0.1, 0.35], E: [8, 0, 0.75], I: [5, 0, 0.9], O: [10, 0.85, 0], U: [5, 1, 0], PP: [0, 0.35, 0], FF: [2, 0, 0.3] };
const DEG = Math.PI / 180, UP = new Vector3(0, 1, 0), AHEAD = new Vector3(0, 0, 1), RIGHT = new Vector3(1, 0, 0);
const NECK = [["neck1", 0.25], ["neck2", 0.3], ["head", 0.45]];
/** What darkens the ground under it: bone, radius of a ball around it. */
const BALLS = [["toesL", 0.034], ["toesR", 0.034], ["padsL", 0.034], ["padsR", 0.034], ["chest", 0.105], ["spine", 0.09], ["hips", 0.095], ["head", 0.07]];
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const angle = (x) => Math.atan2(Math.sin(x), Math.cos(x));

/**
 * @param kind a key of PETS · street from createStreet · shells how many layers of hair (0: painted hair only)
 * @param ground (x, z) → height of the ground, so that the paws stand on it
 */
export async function createPet(kind, { street, light, ground = () => 0, shells = 12, direct = false, haze = 5, large = false, shadow = 768, coat = null, collar = null }) {
  const files = PETS[kind], names = LOOKS[kind].coats, own = names.includes(coat) ? coat : names[0];
  const [gltf, colour, detail] = await Promise.all([
    fetchFile(files.model).then(readModel),
    loadPicture(files.pictures[own], { large, colour: true, sharp: 4 }),
    loadPicture(files.pictures.detail, { large, sharp: 4 }),
  ]);
  const look = LOOKS[kind], root = new Group(), figure = gltf.scene, { slots } = street;
  const lit = createLit({ slots, size: shadow }), pelt = createPelt({ light, slots, lit, look, shells, direct, haze });
  pelt.coat.value = colour;
  pelt.detail.value = detail;
  root.add(figure);
  root.updateMatrixWorld(true);

  const bones = {}, meshes = [], shapes = [];
  let lamp = null;
  figure.traverse((o) => {
    if (o.isBone) bones[o.name] = o;
    if (o.isMesh) meshes.push(o);
  });
  for (const mesh of meshes) {
    const name = mesh.userData.part;
    mesh.material.dispose();
    mesh.material = pelt.materials[name];
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    if (mesh.morphTargetInfluences) shapes.push(mesh);
    if (name === "Lamp") lamp = mesh;
    if (name === "Coat") {
      const fur = pelt.furFor(mesh);
      if (fur) mesh.parent.add(fur);
    }
    if (["Coat", "Collar"].includes(name)) mesh.parent.add(lit.caster(mesh));
  }

  // How every bone stands at rest, in the axes of the body: x to its left, y up, z ahead.
  const rest = {};
  for (const [name, bone] of Object.entries(bones)) {
    rest[name] = { turn: bone.getWorldQuaternion(new Quaternion()), at: bone.getWorldPosition(new Vector3()), local: bone.quaternion.clone(), place: bone.position.clone(), clip: bone.quaternion.clone() };
  }
  const eyes = ["L", "R"].filter((s) => bones[`eye${s}`]).map((s) => {
    const gaze = UP.clone().applyQuaternion(rest[`eye${s}`].turn); // the eye bone points where the eye looks
    return { s, bone: bones[`eye${s}`], at: rest[`eye${s}`].at.clone().sub(rest.head.at), gaze, hinge: UP.clone().cross(gaze).normalize(), now: gaze.clone() };
  });
  const between = eyes.reduce((sum, e) => sum.add(e.at), new Vector3()).divideScalar(eyes.length || 1);

  const mixer = new AnimationMixer(figure);
  const actions = Object.fromEntries(gltf.animations.map((clip) => [clip.name, mixer.clipAction(clip)]));
  let state = "idle", base = "idle", playing = null, gait = "walking";
  function play(name, fade = 0.42, step = null) {
    const next = actions[STATES[name].clip];
    if (!next || next === playing) return;
    const once = Boolean(STATES[name].then) || name === "error";
    next.reset();
    if (step !== null) next.time = step * next.getClip().duration; // the same paw is on the ground
    next.setLoop(once ? LoopOnce : LoopRepeat, once ? 1 : Infinity);
    next.clampWhenFinished = once;
    next.enabled = true;
    next.setEffectiveTimeScale(1).setEffectiveWeight(1).play();
    if (playing && fade) {
      next.fadeIn(fade);
      playing.fadeOut(fade);
    } else playing?.stop();
    playing = next;
  }
  mixer.addEventListener("finished", ({ action }) => {
    if (action !== playing || !STATES[state].then) return;
    state = base === state ? STATES[state].then : base;
    play(state, 0.5);
  });
  play("idle", 0);

  const now = { smile: 0.5, frown: 0, brow: 0, lids: 1, jaw: 0, round: 0, wide: 0, yaw: 0, pitch: 0, level: 0, lean: 0, speed: 0, breath: 0, lamp: 1 };
  const q = new Quaternion(), r = new Quaternion(), acc = new Quaternion(), above = new Quaternion(), body = new Quaternion(), headTurn = new Quaternion();
  const v = new Vector3(), w = new Vector3(), to = new Vector3(), eyeAt = new Vector3(), flameAt = new Vector3(), middle = new Vector3();
  let target = null, blinkAt = 1.5, blink = 0, again = false, clock = 0, words = null, loudness = null, light1 = 1, path = null, shy = false, face = null, turning = false;

  /** Turns a bone by a rotation given in the axes of the body at rest, on top of its movement. */
  const turnBone = (name, turn) => {
    const up = rest[bones[name].parent.name]?.turn ?? body.identity();
    bones[name].quaternion.premultiply(q.copy(up).invert().multiply(turn).multiply(up));
  };
  const setShape = (name, value) => {
    for (const mesh of shapes) {
      const i = mesh.morphTargetDictionary?.[name];
      if (i !== undefined) mesh.morphTargetInfluences[i] = value;
    }
  };
  const soften = (dt, rate) => (dt ? 1 - Math.exp(-dt * rate) : 1);

  function goAlong(dt) {
    const next = path.points[0];
    to.copy(next).sub(root.position).setY(0);
    const left = to.length(), last = path.points.length === 1, quick = path.speed > look.pace * 1.5;
    const heading = angle(Math.atan2(to.x, to.z) - root.rotation.y);
    const wish = Math.min(path.speed, last ? Math.max(0.35, Math.sqrt((quick ? 9 : 2.4) * left)) : path.speed) * clamp(1.25 - Math.abs(heading), 0.25, 1);
    now.speed += clamp(wish - now.speed, -7 * dt, (quick ? 7 : 2.6) * dt);
    if (left > 0.02) root.rotation.y += heading * soften(dt, 5.5);
    const step = now.speed * dt;
    // it does not go up to a corner, it goes round it
    if (last ? step < left : left > 0.35) root.position.addScaledVector(to, step / left);
    else {
      if (last) root.position.set(next.x, root.position.y, next.z);
      path.points.shift();
      if (!path.points.length) {
        const { done, end, after } = path;
        path = null;
        now.speed = 0;
        pet.set(after);
        if (end !== null) face = end;
        done(true);
      }
    }
  }

  function turnAround(dt) {
    const left = angle(face - root.rotation.y);
    if (!turning && Math.abs(left) > 0.5) {
      turning = true; // a real dog takes a few steps to turn
      play("walking", 0.25);
    }
    root.rotation.y += clamp(left * soften(dt, 5), -3.2 * dt, 3.2 * dt);
    if (Math.abs(left) > 0.05) return;
    face = null;
    if (turning) {
      turning = false;
      play(state, 0.4);
    }
  }

  /** Neck and head turn towards what it looks at, the eyes do the rest. */
  function gaze(dt, show) {
    root.getWorldQuaternion(body);
    bones.head.getWorldQuaternion(r);
    headTurn.copy(body).invert().multiply(r).multiply(q.copy(rest.head.turn).invert()); // how the movement holds the head
    let yaw = 0, pitch = 0;
    const share = target ? (show.look ?? 0) * (shy ? 0 : 1) : 0;
    bones.head.getWorldPosition(eyeAt);
    root.worldToLocal(eyeAt).add(v.copy(between).applyQuaternion(headTurn));
    if (share) {
      to.copy(target);
      root.worldToLocal(to).sub(eyeAt);
      w.copy(AHEAD).applyQuaternion(headTurn);
      const side = Math.atan2(to.x, to.z), high = Math.atan2(to.y, Math.hypot(to.x, to.z));
      if (Math.abs(side) < 2.1) {
        yaw = (clamp(side, -1.15, 1.15) - Math.atan2(w.x, w.z)) * share * 0.72;
        pitch = (clamp(high, -0.6, 0.6) - Math.asin(clamp(w.y, -1, 1))) * share * 0.62;
      }
    } else if (shy) yaw = 0.7;
    now.yaw += (yaw - now.yaw) * soften(dt, 5.5);
    now.pitch += (pitch - now.pitch) * soften(dt, 5.5);
    acc.identity();
    for (const [name, part] of NECK) {
      if (!bones[name]) continue;
      // the parts of the turn, in the axes of the scene
      r.setFromAxisAngle(UP, now.yaw * part).multiply(q.setFromAxisAngle(RIGHT, -now.pitch * part));
      r.premultiply(body).multiply(q.copy(body).invert());
      bones[name].parent.getWorldQuaternion(above).premultiply(acc);
      acc.premultiply(r);
      bones[name].quaternion.premultiply(q.copy(above).invert().multiply(r).multiply(above));
    }
    // the eyes: from the head as it stands now
    headTurn.premultiply(q.copy(body).invert().multiply(acc).multiply(body));
    const glance = Math.sin(clock * 0.7) * Math.sin(clock * 1.9) > 0.86 ? 0.16 : 0;
    let high = 0;
    for (const e of eyes) {
      if (show.eyes) w.set(Math.sin(show.eyes[0]), show.eyes[1], 1);
      else if (share) {
        w.copy(to.copy(target));
        root.worldToLocal(w).sub(v.copy(e.at).sub(between).applyQuaternion(headTurn).add(eyeAt));
        w.normalize().applyQuaternion(q.copy(headTurn).invert());
        w.x += glance;
      } else w.set(glance, -0.02, 1);
      w.normalize();
      if (e.gaze.dot(w) < 0.82) { // no further than 35 degrees from the middle
        v.copy(w).addScaledVector(e.gaze, -e.gaze.dot(w)).normalize();
        w.copy(e.gaze).multiplyScalar(0.82).addScaledVector(v, 0.572);
      }
      e.now.lerp(w, soften(dt, 18)).normalize();
      high += e.now.y / eyes.length;
      turnBone(`eye${e.s}`, r.setFromUnitVectors(e.gaze, e.now));
    }
    return high;
  }

  function eyelids(dt, show, high) {
    blinkAt -= dt;
    if (blinkAt < 0) {
      blink = 1;
      again = !again && Math.random() < 0.16;
      blinkAt = again ? 0.26 : 2.4 + Math.random() * 3.8;
    }
    blink = Math.max(0, blink - dt * 6.5);
    const shut = blink > 0.6 ? (1 - blink) / 0.4 : blink / 0.6;
    now.lids += ((shy ? 0 : (show.lids ?? 0.93)) - now.lids) * soften(dt, 9);
    const open = Math.max(0, now.lids * (1 - shut) + Math.min(0, high) * 0.5);
    for (const e of eyes) {
      turnBone(`lidU${e.s}`, r.setFromAxisAngle(e.hinge, (1 - open) * 68 * DEG));
      turnBone(`lidD${e.s}`, r.setFromAxisAngle(e.hinge, -(1 - Math.min(open, 1)) * 15 * DEG));
      const brow = bones[`brow${e.s}`];
      if (!brow) continue;
      now.brow += ((show.brow ?? 0) - now.brow) * soften(dt, 5);
      w.set(-Math.sign(e.at.x) * 0.0012, 0.0050, 0).multiplyScalar(now.brow).addScaledVector(UP, -0.0012 * shut); // the inner brow goes up: the look dogs have for people
      brow.position.copy(rest[`brow${e.s}`].place).add(w.applyQuaternion(q.copy(rest.head.turn).invert()));
    }
  }

  function mouth(dt, show) {
    let jaw = 0, round = 0, wide = 0;
    if (words) {
      const t = words.at(), list = words.timeline;
      while (words.i < list.length - 1 && list[words.i + 1][0] <= t) words.i += 1;
      const shape = list.length && t >= list[0][0] ? SPEECH[list[words.i][1]] : null;
      if (shape) {
        const loud = words.loud ? Math.min(1, words.loud() * 1.6) : 1;
        [jaw, round, wide] = [shape[0] * loud, shape[1], shape[2] * loud];
      }
    } else if (loudness) {
      now.level += (Math.min(1, loudness()) - now.level) * soften(dt, 26);
      const turn = 0.5 + 0.5 * Math.sin(clock * 9.1);
      [jaw, round, wide] = [13 * now.level, now.level * (1 - turn) * 0.7, now.level * turn * 0.5];
    }
    const quick = soften(dt, 22), talking = words || loudness ? 1 : 0;
    now.jaw += (jaw - now.jaw) * quick;
    now.round += (round - now.round) * quick;
    now.wide += (wide - now.wide) * quick;
    now.smile += ((show.smile ?? 0) - now.smile) * soften(dt, 6);
    now.frown += ((show.frown ?? 0) - now.frown) * soften(dt, 6);
    if (bones.jaw) turnBone("jaw", r.setFromAxisAngle(RIGHT, now.jaw * DEG));
    setShape("round", now.round);
    setShape("smile", clamp(now.smile * (1 - 0.45 * talking) + now.wide * 0.6, 0, 1));
    setShape("frown", now.frown * (1 - 0.5 * talking));
  }

  /** What the shaders of the coat, the lamp and the ground want to know about it just now. */
  function report(dt) {
    root.updateMatrixWorld(true);
    const busy = ["walk", "greet", "guide", "cheer"].includes(STATES[state].clip) || turning; // running shows as walking
    now.breath += dt * (state === "sleeping" ? 1.25 : busy ? 13 : 2.1);
    bones.chest.getWorldPosition(v);
    lit.breath.set(v.x, v.y - 0.03, v.z, (0.5 + 0.5 * Math.sin(now.breath)) * (busy ? 0.0022 : 0.0038));
    BALLS.forEach(([name, radius], i) => {
      const ball = slots.uBlob.value[i];
      if (!ball) return;
      if (bones[name]) bones[name].getWorldPosition(v);
      ball.set(v.x, v.y, v.z, bones[name] ? radius : 0.001);
    });
    now.lamp += (light1 - now.lamp) * soften(dt, 6);
    const flicker = 0.96 + 0.04 * Math.sin(clock * 3.1);
    pelt.lamp.value = now.lamp * flicker;
    // wide in the dark, wider still when somebody strokes it
    const dark = Math.min(1, Math.max(0, (6 - light.altitude) / 12)), fond = state === "petted" ? 3 : 0;
    pelt.pupil.value += (look.pupil[0] + (look.pupil[1] - look.pupil[0]) * dark + fond - pelt.pupil.value) * soften(dt, 2.5);
    if (lamp) lamp.localToWorld(lamp.getVertexPosition(0, flameAt));
    slots.uGlowAt.value.copy(flameAt);
    slots.uGlowTint.value.set(3.2, 1.75, 0.62).multiplyScalar(0.42 * now.lamp * flicker);
  }

  const pet = {
    kind, root, bones, pelt, lit, coats: names, coat: own,
    get state() {
      return state;
    },
    get walking() {
      return Boolean(path);
    },
    /** @param next a key of STATES · once: go back to what was shown before when it ends */
    set(next, { once = false, fade } = {}) {
      if (!STATES[next]) return;
      if (!once && !STATES[next].then) base = next;
      if (next === state) return;
      state = next;
      if (!turning) play(next, fade);
    },
    /** What it looks at: a point in the scene, or null for straight ahead. */
    look(point) {
      target = point;
    },
    /** Turns on the spot until it faces this way (radians; 0 is towards +z). */
    face(way) {
      face = way;
    },
    collar(colour) {
      const n = parseInt(String(colour).slice(1), 16), part = (s) => (((n >> s) & 255) / 255) ** 2.2;
      if (Number.isFinite(n)) pelt.collar.set(part(16), part(8), part(0));
    },
    /** Looks away with its eyes shut while someone types a password. */
    privacy(on) {
      shy = on;
    },
    /** The lamp on the collar: 0 out, 1 lit. */
    lantern(strength) {
      light1 = strength;
    },
    flame: (out) => out.copy(flameAt),
    head: (out) => bones.head.getWorldPosition(out),
    /** Moves the mouth along a list of [seconds, shape]; `at()` gives the seconds that have been spoken, `loud()` how loud it is just now. */
    speak(timeline, at, loud = null) {
      words = timeline ? { timeline, at, loud, i: 0 } : null;
      loudness = null;
    },
    /** Moves the mouth by how loud the voice is right now (0 to 1), for recorded speech. */
    loud(read) {
      loudness = read;
      words = null;
    },
    quiet() {
      words = loudness = null;
    },
    place(position, yaw = 0) {
      path?.done(false);
      path = face = null;
      turning = false;
      now.speed = 0;
      root.position.copy(position);
      root.rotation.set(0, yaw, 0);
      now.lean = 0;
    },
    /** Walks along points, then resolves true. Calling it again, or place(), replaces the walk (which resolves false). */
    walk(points, { speed = look.pace, end = null, after = "idle" } = {}) {
      path?.done(false);
      face = null;
      turning = false;
      return new Promise((done) => {
        path = { points: points.map((p) => p.clone()), speed, end, after, done };
        state = "walking";
        base = "walking";
        if (!["walk", "run"].includes(playing?.getClip().name)) play((gait = "walking"), 0.3);
      });
    },
    /** Which part of it a ray from the camera touches: "head", "body" or null. */
    touched(ray) {
      const near = (name, radius) => bones[name] && ray.distanceSqToPoint(bones[name].getWorldPosition(v)) < radius * radius;
      if (near("head", 0.13) || near("earL", 0.07) || near("earR", 0.07)) return "head";
      return near("chest", 0.15) || near("spine", 0.13) || near("hips", 0.14) ? "body" : null;
    },
    update(dt) {
      clock += dt;
      if (path) goAlong(dt);
      else if (face !== null) turnAround(dt);
      if (path) {
        const way = now.speed > (gait === "running" ? 1.7 : 2) && actions.run ? "running" : "walking";
        if (way !== gait) play((gait = way), 0.24, playing ? playing.time / playing.getClip().duration : null);
      }
      if (playing === actions.walk) playing.setEffectiveTimeScale(turning ? 0.8 : Math.max(0.45, now.speed / look.pace));
      else if (playing === actions.run) {
        const pace = now.speed / look.run; // the faster it is, the longer its strides
        playing.setEffectiveTimeScale(pace > 1 ? Math.sqrt(pace) : Math.max(0.6, pace));
      }
      // its feet on the ground, its body along the slope
      const c = Math.cos(root.rotation.y) * 0.19, s = Math.sin(root.rotation.y) * 0.19, { x, z } = root.position;
      const front = ground(x + s, z + c), back = ground(x - s, z - c), rate = path ? soften(dt, 12) : 1;
      root.position.y += ((front + back) / 2 - root.position.y) * rate;
      now.lean += (Math.atan2(front - back, 0.38) - now.lean) * rate;
      root.rotation.order = "YXZ";
      root.rotation.x = -now.lean;

      for (const name of Object.keys(bones)) bones[name].quaternion.copy(rest[name].clip); // take back what was added last time
      mixer.update(dt);
      for (const name of Object.keys(bones)) rest[name].clip.copy(bones[name].quaternion);
      root.updateMatrixWorld(true);
      const show = STATES[state];
      const high = gaze(dt, show);
      eyelids(dt, show, high);
      mouth(dt, show);
      report(dt);
    },
    /** Draws its shadow pictures and takes the light of the place where it stands. */
    light(renderer) {
      bones.spine.getWorldPosition(middle);
      lit.update(renderer, street, root, middle);
    },
    dispose() {
      path?.done(false);
      path = null;
      mixer.stopAllAction();
      mixer.uncacheRoot(figure);
      for (const ball of slots.uBlob.value) ball.set(0, -100, 0, 0.01);
      slots.uGlowTint.value.set(0, 0, 0);
      for (const mesh of meshes) {
        mesh.geometry.dispose();
        mesh.skeleton?.dispose();
      }
      colour.dispose();
      detail.dispose();
      pelt.dispose();
      lit.dispose();
      root.removeFromParent();
    },
  };
  if (collar) pet.collar(collar);
  pet.update(0);
  return pet;
}
