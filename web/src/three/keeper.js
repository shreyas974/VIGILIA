/**
 * The keeper: the animal people chose, in its scarf and with its lantern. The movement clips come from
 * Blender; eyes, lids, brows and mouth are moved here, on top of them, so the face can react at any moment.
 *
 * A state only shows what is true: pages call state("listening") while the microphone is on, and so on.
 */
import { AnimationMixer, Color, Group, LoopOnce, LoopRepeat, MeshBasicMaterial, Quaternion, Vector3 } from "/vendor/three/three.js";
import { dress } from "./air.js";
import { loadModel } from "./loader.js";

/** clip: the movement · then: what follows a movement that plays once · the rest is the face, 0 to 1 */
export const STATES = Object.freeze({
  idle: { clip: "idle", smile: 0.35 },
  greeting: { clip: "greet", then: "idle", smile: 0.95, brow: 0.55 },
  listening: { clip: "listen", smile: 0.25, brow: 0.4, lids: 1.12 },
  thinking: { clip: "think", smile: 0.08, brow: 0.3, tilt: 0.25, eyes: [-0.6, 0.6] },
  speaking: { clip: "talk", smile: 0.35, brow: 0.15 },
  explaining: { clip: "explain", smile: 0.3, brow: 0.3 },
  pointing: { clip: "point", smile: 0.45, brow: 0.35 },
  guiding: { clip: "guide", smile: 0.55, brow: 0.2 },
  walking: { clip: "walk", smile: 0.45 },
  reassuring: { clip: "reassure", smile: 0.6, tilt: 0.35, lids: 0.84 },
  warning: { clip: "warn", frown: 0.35, tilt: -0.55, lids: 1.15 },
  error: { clip: "error", frown: 0.55, tilt: 0.75, lids: 0.88 },
  sleeping: { clip: "sleep", smile: 0.3, lids: 0 },
  celebrating: { clip: "cheer", then: "idle", smile: 1, brow: 0.65 },
  petted: { clip: "petted", smile: 0.9, lids: 0.3, tilt: 0.2 },
  yawning: { clip: "yawn", then: "idle", lids: 0.25, tilt: 0.4, jaw: 1 },
});
const SHAPES = ["aa", "E", "I", "O", "U", "PP", "FF"];
/** How far the chin drops for each mouth shape. */
const JAW = { aa: 0.95, E: 0.5, I: 0.28, O: 0.72, U: 0.34, PP: 0, FF: 0.1 };
const LIVE = ["head", "eyeL", "eyeR", "lidUL", "lidUR", "lidDL", "lidDR", "browL", "browR", "earL", "earR"];
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const DEG = Math.PI / 180;

export async function createKeeper({ kind = "otter", collar = "#306b59", air } = {}) {
  const [model, moves] = await Promise.all([loadModel(kind), loadModel("motion")]);
  const root = new Group(), figure = model.scene;
  root.add(figure);
  root.updateMatrixWorld(true);

  const bones = {}, faces = [], glow = [];
  const scarf = new Color(collar);
  let flame = null, scarfMaterial = null;
  figure.traverse((o) => {
    if (o.isBone) bones[o.name] = o;
    if (!o.isMesh) return;
    o.frustumCulled = false;
    if (o.morphTargetInfluences) faces.push(o);
    const { name } = o.material;
    if (name === "LampGlow" || name === "Spark") {
      o.material = new MeshBasicMaterial({ color: name === "Spark" ? 0xffffff : 0xffc46f, fog: false });
      if (name === "LampGlow") {
        glow.push(o.material);
        const v = new Vector3(), sum = new Vector3(), count = o.geometry.attributes.position.count;
        for (let i = 0; i < count; i += 1) sum.add(o.localToWorld(o.getVertexPosition(i, v)));
        flame = sum.divideScalar(count); // where the flame is while the figure stands at rest
      }
      return;
    }
    const material = o.material.clone();
    material.name = name;
    if (name === "Eye") material.roughness = 0.14;
    if (name === "Brass") Object.assign(material, { metalness: 0.25, roughness: 0.38 });
    if (name === "Scarf") {
      material.color.copy(scarf);
      scarfMaterial = material;
    }
    if (name === "Glass") material.depthWrite = false;
    o.castShadow = name !== "Glass";
    o.receiveShadow = false;
    o.material = air ? dress(material, air, { rim: { Fur: 0.3, Scarf: 0.2 }[name] ?? 0 }) : material;
  });

  // The bones' own axes, so "nod" and "turn" mean the same for every bone.
  const live = {};
  for (const name of LIVE) {
    const bone = bones[name], turn = bone.getWorldQuaternion(new Quaternion()).invert(), above = bone.parent.getWorldQuaternion(new Quaternion()).invert();
    live[name] = {
      bone,
      x: X.clone().applyQuaternion(turn), y: Y.clone().applyQuaternion(turn), z: Z.clone().applyQuaternion(turn),
      up: Y.clone().applyQuaternion(above).multiplyScalar(1 / bone.parent.getWorldScale(new Vector3()).y),
      from: bone.quaternion.clone(), place: bone.position.clone(),
    };
  }
  const flameAt = flame ? bones.lantern.worldToLocal(flame.clone()) : new Vector3();
  const headAt = new Vector3();

  const mixer = new AnimationMixer(figure);
  const actions = Object.fromEntries(moves.animations.map((clip) => [clip.name, mixer.clipAction(clip)]));
  let state = "idle", playing = null, base = "idle";
  function play(name, fade = 0.32) {
    const next = actions[STATES[name].clip];
    if (!next || next === playing) return;
    const once = Boolean(STATES[name].then) || name === "error";
    next.reset();
    next.setLoop(once ? LoopOnce : LoopRepeat, once ? 1 : Infinity);
    next.clampWhenFinished = once;
    next.enabled = true;
    next.setEffectiveWeight(1).play();
    if (playing) {
      next.fadeIn(fade);
      playing.fadeOut(fade);
    }
    playing = next;
  }
  mixer.addEventListener("finished", ({ action }) => {
    if (action !== playing || !STATES[state].then) return;
    state = base === state ? STATES[state].then : base;
    play(state, 0.4);
  });
  play("idle");

  const now = { smile: 0.35, frown: 0, brow: 0, tilt: 0, lids: 1, jaw: 0, eyeX: 0, eyeY: 0, yaw: 0, pitch: 0, level: 0 };
  const mouth = Object.fromEntries(SHAPES.map((s) => [s, 0]));
  const q = new Quaternion(), v = new Vector3(), to = new Vector3();
  let look = null, blinkAt = 1.5, blink = 0, again = false, clock = 0, words = null, loudness = null, light = 1, path = null, shy = false;

  const turnBy = (name, axis, angle) => live[name].bone.quaternion.multiply(q.setFromAxisAngle(live[name][axis], angle));
  const setShape = (name, value) => {
    for (const mesh of faces) {
      const i = mesh.morphTargetDictionary?.[name];
      if (i !== undefined) mesh.morphTargetInfluences[i] = value;
    }
  };

  const keeper = {
    root,
    bones,
    kind,
    get state() {
      return state;
    },
    /** @param next a key of STATES · once: go back to what was shown before when it ends */
    set(next, { once = false, fade } = {}) {
      if (!STATES[next]) return;
      if (!once && !STATES[next].then) base = next;
      if (next === state) return;
      state = next;
      play(next, fade);
    },
    /** What it looks at: a point in the scene, or null for straight ahead. */
    look(target) {
      look = target;
    },
    collar(colour) {
      scarfMaterial?.color.set(colour);
    },
    /** Eyes shut while someone types a password. */
    privacy(on) {
      shy = on;
    },
    /** The lantern: 0 out, 1 lit. */
    lantern(strength) {
      light = strength;
    },
    flame(out) {
      return bones.lantern.localToWorld(out.copy(flameAt));
    },
    head(out) {
      return bones.head.getWorldPosition(out);
    },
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
      path = null;
      root.position.copy(position);
      root.rotation.y = yaw;
    },
    /** Walks along points, then resolves. Calling it again, or place(), replaces the walk. */
    walk(points, { speed = 1.25, end = null } = {}) {
      path?.done(false);
      return new Promise((done) => {
        path = { points: points.map((p) => p.clone()), speed, end, done };
        keeper.set("walking");
      });
    },
    get walking() {
      return Boolean(path);
    },
    update(dt) {
      clock += dt;
      const face = STATES[state], soft = (rate) => (dt ? 1 - Math.exp(-dt * rate) : 1);
      if (path) {
        const next = path.points[0];
        to.copy(next).sub(root.position);
        const left = to.length(), step = path.speed * dt;
        const heading = Math.atan2(to.x, to.z);
        const turn = Math.atan2(Math.sin(heading - root.rotation.y), Math.cos(heading - root.rotation.y));
        if (Math.hypot(to.x, to.z) > 0.02) root.rotation.y += turn * soft(6);
        if (step >= left) {
          root.position.copy(next);
          path.points.shift();
          if (!path.points.length) {
            const { done, end } = path;
            path = null;
            keeper.set("idle");
            if (end !== null) keeper.face = end;
            done(true);
          }
        } else root.position.addScaledVector(to, step / left);
      } else if (typeof keeper.face === "number") {
        const turn = Math.atan2(Math.sin(keeper.face - root.rotation.y), Math.cos(keeper.face - root.rotation.y));
        root.rotation.y += turn * soft(4);
        if (Math.abs(turn) < 0.01) keeper.face = null;
      }

      for (const name of LIVE) live[name].bone.quaternion.copy(live[name].from); // take back what was added last time
      mixer.update(dt);
      for (const name of LIVE) live[name].from.copy(live[name].bone.quaternion);
      root.updateMatrixWorld(true);

      // head and eyes follow what it looks at
      let yaw = 0, pitch = 0;
      if (look && state !== "sleeping" && state !== "thinking") {
        bones.head.getWorldPosition(headAt);
        root.worldToLocal(to.copy(look));
        root.worldToLocal(v.copy(headAt)).y += 0.18;
        to.sub(v);
        yaw = Math.max(-0.9, Math.min(0.9, Math.atan2(to.x, Math.max(to.z, 0.05))));
        pitch = Math.max(-0.4, Math.min(0.45, -Math.atan2(to.y, Math.hypot(to.x, to.z))));
        if (to.z < -0.3) yaw = pitch = 0; // behind it
      }
      now.yaw += (yaw - now.yaw) * soft(5);
      now.pitch += (pitch - now.pitch) * soft(5);
      turnBy("head", "y", now.yaw * 0.55);
      turnBy("head", "x", now.pitch * 0.5);
      const [ex, ey] = face.eyes ?? [now.yaw * 0.75, -now.pitch * 0.7];
      const dart = Math.sin(clock * 0.7) * Math.sin(clock * 1.9) > 0.86 ? 0.12 : 0; // now and then a glance
      now.eyeX += (ex + dart - now.eyeX) * soft(14);
      now.eyeY += (ey - now.eyeY) * soft(14);
      for (const side of ["L", "R"]) {
        turnBy(`eye${side}`, "y", now.eyeX * 24 * DEG);
        turnBy(`eye${side}`, "x", -now.eyeY * 18 * DEG);
      }

      // blinking
      blinkAt -= dt;
      if (blinkAt < 0) {
        blink = 1;
        again = !again && Math.random() < 0.16;
        blinkAt = again ? 0.24 : 2.2 + Math.random() * 3.6;
      }
      blink = Math.max(0, blink - dt * 7);
      const shut = blink > 0.6 ? (1 - blink) / 0.4 : blink / 0.6;
      now.lids += ((shy ? 0 : (face.lids ?? 1)) - now.lids) * soft(9);
      const open = Math.max(0, now.lids * (1 - shut) - now.pitch * 0.12);
      for (const side of ["L", "R"]) {
        turnBy(`lidU${side}`, "x", (1 - open) * 74 * DEG);
        turnBy(`lidD${side}`, "x", -(1 - Math.min(open, 1)) * 22 * DEG);
      }
      // brows
      now.brow += ((face.brow ?? 0) - now.brow) * soft(8);
      now.tilt += ((face.tilt ?? 0) - now.tilt) * soft(8);
      for (const [name, side] of [["browL", -1], ["browR", 1]]) {
        live[name].bone.position.copy(live[name].place).addScaledVector(live[name].up, now.brow * 0.028 - Math.max(0, -now.tilt) * 0.014 - shut * 0.004);
        turnBy(name, "z", side * (now.tilt + 0.55) * 17 * DEG); // 0.55: a friendly look at rest
      }

      // mouth
      const want = Object.fromEntries(SHAPES.map((s) => [s, 0]));
      let jaw = 0;
      if (words) {
        const t = words.at();
        const list = words.timeline;
        while (words.i < list.length - 1 && list[words.i + 1][0] <= t) words.i += 1;
        const shape = t < list[0][0] ? null : list[words.i][1];
        if (shape && want[shape] !== undefined) {
          const wide = words.loud ? Math.min(1, words.loud() * 1.6) : 1;
          want[shape] = shape === "PP" ? 1 : wide;
          jaw = JAW[shape] * wide;
        }
      } else if (loudness) {
        const loud = Math.min(1, loudness());
        now.level += (loud - now.level) * soft(26);
        const round = 0.5 + 0.5 * Math.sin(clock * 9.1);
        want.aa = now.level * (0.35 + 0.65 * round);
        want.O = now.level * (1 - round) * 0.7;
        want.E = now.level * 0.25 * (0.5 + 0.5 * Math.sin(clock * 13.7));
        jaw = now.level;
      }
      if (face.jaw) {
        const wide = Math.sin(Math.PI * Math.min(1, (playing?.time ?? 0) / Math.max(0.1, playing?.getClip().duration ?? 1)));
        want.aa = Math.max(want.aa, wide * face.jaw);
        jaw = Math.max(jaw, wide * face.jaw);
      }
      let talking = 0;
      for (const s of SHAPES) {
        mouth[s] += (want[s] - mouth[s]) * soft(22);
        setShape(s, mouth[s]);
        talking = Math.max(talking, mouth[s]);
      }
      now.jaw += (jaw - now.jaw) * soft(22);
      now.smile += ((face.smile ?? 0) - now.smile) * soft(7);
      now.frown += ((face.frown ?? 0) - now.frown) * soft(7);
      setShape("jaw", now.jaw);
      setShape("smile", now.smile * (1 - talking * 0.6));
      setShape("frown", now.frown * (1 - talking * 0.6));
      for (const material of glow) material.color.setRGB(1, 0.77, 0.44).multiplyScalar(0.35 + light * (0.95 + 0.05 * Math.sin(clock * 3.1)));
      root.updateMatrixWorld(true);
    },
    dispose() {
      mixer.stopAllAction();
      figure.traverse((o) => {
        if (!o.isMesh) return;
        o.geometry.dispose();
        o.material.dispose();
        o.skeleton?.dispose();
      });
    },
  };
  return keeper;
}
