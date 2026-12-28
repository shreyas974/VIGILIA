/**
 * The clay companions. Every pet is built here from the same few hand-made parts: pressed blobs, rolled sausages and
 * thin pads of another colour pushed on top. No model is downloaded and nothing is a photograph: shapes, fingerprints,
 * shade and light are worked out by this file.
 *
 *   buildCompanion("dog", { collar }) -> { root, rig, ... }   the figure alone
 *   mountCompanion(host, { pet, collar }) -> { pose, level, look, destroy }   a live picture, or null without WebGL
 *
 * A pose only shows what the assistant really does; the page says which one (see pages/*.js). It draws at most 30 times
 * a second, only on screen, and once only when movement is not wanted (ui/graphics.js).
 */

import {
  BufferAttribute, Color, DirectionalLight, ExtrudeGeometry, Group, HalfFloatType, HemisphereLight, LinearFilter,
  Matrix4, Mesh, MeshStandardMaterial, NeutralToneMapping, PCFShadowMap, PMREMGenerator, PerspectiveCamera,
  PlaneGeometry, Scene, ShaderMaterial, Shape, SphereGeometry, TorusGeometry, Vector2, Vector3, WebGLRenderTarget,
  WebGLRenderer,
} from "/vendor/three/three.js";
import { blob, clayHeights, clayMaterial, duskSky, knead, nextSeed, noise, resetSeeds, roll, smooth, softNormals } from "./clay.js";
import { stillness } from "../ui/graphics.js";
import { theme } from "../ui/theme.js";

const FRAME_MS = 1000 / 30;
export const POSES = Object.freeze(["idle", "listening", "thinking", "speaking", "happy", "resting"]);

/* ---------- The parts ---------- */

/** A thin pad of another colour pressed onto a part: it stands out where `where(p, n)` is above 0 and has a soft edge. */
function pad(base, where, thick = 0.022) {
  const geometry = base.clone(), place = geometry.attributes.position, normal = base.attributes.normal, p = new Vector3(), n = new Vector3(), keep = new Uint8Array(place.count);
  for (let i = 0; i < place.count; i++) {
    p.fromBufferAttribute(place, i);
    n.fromBufferAttribute(normal, i);
    const m = where(p, n) + noise(p.x * 4, p.y * 4, p.z * 4 + 9) * 0.035;
    const h = m > 0 ? thick * Math.tanh((m * 0.45) / thick) : Math.max(-0.05, m * 0.45); // straight through 0: a clean edge
    keep[i] = m > -0.25 ? 1 : 0;
    p.addScaledVector(n, h);
    place.setXYZ(i, p.x, p.y, p.z);
  }
  const index = [...base.index.array], used = [];
  for (let i = 0; i < index.length; i += 3) if (keep[index[i]] || keep[index[i + 1]] || keep[index[i + 2]]) used.push(index[i], index[i + 1], index[i + 2]);
  geometry.setIndex(used);
  softNormals(geometry);
  geometry.userData.seed = nextSeed();
  return geometry;
}
/** Grooves between the toes. */
const toes = (gap, deep = 0.028) => (p) => {
  const front = smooth(0.02, 0.16, p.z);
  for (const x of [-gap, gap]) {
    const cut = Math.exp(-((p.x - x) ** 2) / 0.00045) * front * deep;
    p.z -= cut * 1.5;
    p.y -= p.y > 0 ? cut : 0;
  }
  if (p.y < 0) p.y *= 0.72; // it stands flat
};

/** A little star with round points, for the collar. */
function star(size) {
  const outline = new Shape();
  for (let i = 0; i <= 10; i++) {
    const a = (i * Math.PI) / 5, r = i % 2 ? size * 0.52 : size, x = Math.sin(a) * r, y = Math.cos(a) * r;
    if (i) outline.lineTo(x, y);
    else outline.moveTo(x, y);
  }
  const geometry = new ExtrudeGeometry(outline, { depth: 0.012, bevelEnabled: true, bevelSize: 0.028, bevelThickness: 0.024, bevelSegments: 5 });
  geometry.computeVertexNormals();
  return geometry;
}

export const CLAY_COLLARS = Object.freeze({ green: "#2f6a50", red: "#a8432f", blue: "#3b6590", gold: "#c08a35" });

/** Colours of each pet: coat, second coat, light parts, and the inside of the ears. */
const COATS = Object.freeze({
  dog: { coat: "#dfb588", patch: "#96644a", light: "#f8ecda", ear: "#a9744f", inner: "#efb7a0", nose: "#3a241c" },
});

export const COMPANIONS = Object.freeze(Object.keys(COATS));

/** Everything that moves, with its place at rest. */
function figure() {
  const group = (parent, x = 0, y = 0, z = 0) => {
    const g = new Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  };
  const root = new Group(), trunk = group(root), head = group(root, 0, 1.36, 0.02);
  return { root, trunk, head, group };
}

/**
 * Soft shade where parts meet and near the ground, worked out once at rest and kept in the colour of each point.
 * Every part counts as a rounded box of its own size. The shade is warm, never black.
 */
function* contactShade(root, parts) {
  root.updateMatrixWorld(true);
  const solids = parts.filter((part) => part.solid).map(({ mesh }) => {
    mesh.geometry.computeBoundingBox();
    const { min, max } = mesh.geometry.boundingBox;
    return { mesh, inverse: new Matrix4().copy(mesh.matrixWorld).invert(), middle: min.clone().add(max).multiplyScalar(0.5), size: max.clone().sub(min).multiplyScalar(0.5) };
  });
  const p = new Vector3(), n = new Vector3(), q = new Vector3(), centre = new Vector3(), tint = new Color(), DEEP = new Color("#8a4a35");
  for (const { mesh, color, thin = 0, bare = false } of parts) {
    yield;
    const { position, normal } = mesh.geometry.attributes, colors = new Float32Array(position.count * 3), clay = new Float32Array(position.count * 2);
    const seed = mesh.geometry.userData.seed ?? 1, base = new Color(color);
    mesh.geometry.computeBoundingSphere();
    const reach = mesh.geometry.boundingSphere.radius + 0.2;
    centre.copy(mesh.geometry.boundingSphere.center).applyMatrix4(mesh.matrixWorld);
    const near = solids.filter((s) => s.mesh !== mesh && q.copy(s.middle).applyMatrix4(s.mesh.matrixWorld).distanceTo(centre) < reach + Math.max(s.size.x, s.size.y, s.size.z));
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      n.fromBufferAttribute(normal, i).transformDirection(mesh.matrixWorld);
      let open = 1;
      for (const reachOut of [0.07, 0.2]) {
        for (const s of near) {
          q.copy(p).addScaledVector(n, reachOut).applyMatrix4(s.inverse).sub(s.middle);
          const k = Math.hypot(q.x / s.size.x, q.y / s.size.y, q.z / s.size.z), l = Math.hypot(q.x / s.size.x ** 2, q.y / s.size.y ** 2, q.z / s.size.z ** 2) || 1;
          open *= 1 - 0.42 * Math.max(0, Math.min(1, 1 - (k * (k - 1)) / l / reachOut));
        }
        open *= 1 - 0.3 * Math.max(0, Math.min(1, 1 - (p.y + n.y * reachOut) / reachOut));
      }
      const w = noise(p.x * 2.1 + seed, p.y * 2.1, p.z * 2.1) * 0.05 + noise(p.x * 6, p.y * 6 + seed, p.z * 6) * 0.025;
      tint.copy(base).multiplyScalar(1 + w);
      const shade = (1 - Math.max(0.12, open)) * (bare ? 0.3 : 1);
      tint.r *= 1 - shade * (1 - DEEP.r * 1.1);
      tint.g *= 1 - shade * (1 - DEEP.g * 0.9);
      tint.b *= 1 - shade * (1 - DEEP.b * 0.9);
      tint.toArray(colors, i * 3);
      clay[i * 2] = seed * 0.37;
      clay[i * 2 + 1] = typeof thin === "function" ? thin(position, i) : thin;
    }
    mesh.geometry.setAttribute("color", new BufferAttribute(colors, 3));
    mesh.geometry.setAttribute("clay", new BufferAttribute(clay, 2));
  }
}

/**
 * Makes the figure in small steps, so that a press is never held up: use `await inSlices(buildCompanion(...))`.
 * It gives { root, rig, pet }; `rig` holds what a pose moves.
 */
export async function inSlices(steps, slice = 7) {
  for (let from = performance.now(), step = steps.next(); ; step = steps.next()) {
    if (step.done) return step.value;
    if (performance.now() - from < slice) continue;
    await new Promise((go) => setTimeout(go));
    from = performance.now();
  }
}
export function* buildCompanion(pet = "dog", { collar = "green", materials } = {}) {
  resetSeeds();
  const kind = COATS[pet] ? pet : "dog", coat = COATS[kind], { root, trunk, head, group } = figure(), parts = [], rig = { root, trunk, head, ears: [], lids: [], under: [], eyes: [], jaw: null, tail: null };
  const { clay, gloss, metal } = materials;
  const add = (parent, geometry, color, { at = [0, 0, 0], turn = [0, 0, 0], solid = true, thin = 0, bare = false, material = clay } = {}) => {
    const mesh = new Mesh(geometry, material);
    mesh.position.set(...at);
    mesh.rotation.set(...turn);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    if (material === clay) parts.push({ mesh, color, solid, thin, bare });
    return mesh;
  };

  // Body: a pear, leaning back a little, with a light bib
  const pear = blob(0.6, 0.76, 0.53, { fine: 1.5, dent: 0.02, shape(p) {
    const up = p.y / 0.76, slim = 1 - 0.3 * smooth(-0.1, 1, up) + 0.07 * smooth(0.1, -0.8, up);
    p.x *= slim;
    p.z = p.z * slim - 0.15 * (0.5 - up * 0.5);
    if (p.y < -0.5) p.y = -0.5 + (p.y + 0.5) * 0.55;
  } });
  add(trunk, pear, coat.coat, { at: [0, 0.66, 0] });
  add(trunk, pad(pear, (p, n) => Math.min(n.z * 1.1 - 0.42, 0.62 - Math.hypot(p.x / 0.62, (p.y - 0.12) / 0.92))), coat.light, { at: [0, 0.66, 0], solid: false });

  for (const s of [-1, 1]) {
    yield;
    // Haunch and hind foot
    add(trunk, blob(0.29, 0.4, 0.44, { dent: 0.018, shape(p) { p.x *= 1 - 0.2 * smooth(0, 0.4, p.y); p.z += p.y * 0.12; } }), coat.coat, { at: [s * 0.47, 0.4, -0.03], turn: [0.1, s * 0.25, s * -0.12] });
    add(root, blob(0.185, 0.145, 0.3, { shape: toes(0.062) }), coat.light, { at: [s * 0.6, 0.1, 0.36], turn: [0, s * 0.42, 0] });
    // Front leg and paw
    add(root, roll([[s * 0.23, 0.95, 0.26], [s * 0.245, 0.6, 0.42], [s * 0.235, 0.16, 0.5]], (t) => 0.15 - 0.012 * t + 0.02 * smooth(0.75, 1, t), { dent: 0.01, around: 28 }), coat.coat);
    add(root, blob(0.182, 0.15, 0.235, { shape: toes(0.06) }), coat.light, { at: [s * 0.235, 0.105, 0.58], turn: [0, s * 0.1, 0] });
  }

  yield;
  // Tail, from behind to one side
  rig.tail = group(trunk, 0.16, 0.24, -0.5);
  const tail = roll([[0, 0, 0], [0.36, -0.02, -0.12], [0.68, 0.16, -0.08], [0.8, 0.5, 0], [0.68, 0.78, 0.06]], (t) => 0.105 + 0.03 * Math.sin(t * Math.PI) - 0.02 * t, { dent: 0.01, around: 24 });
  add(rig.tail, tail, coat.coat);
  add(rig.tail, pad(tail, (p) => (p.y - 0.52) * 1.3 + noise(p.x * 9, 1, p.z * 9) * 0.05, 0.014), coat.light, { solid: false });

  yield;
  // Collar and star
  const band = new TorusGeometry(0.365, 0.062, 18, 72);
  band.rotateX(Math.PI / 2);
  add(trunk, knead(band, { dent: 0.008, shape(p) { p.y *= 1.25; p.z *= 1.06; } }), CLAY_COLLARS[collar] ?? CLAY_COLLARS.green, { at: [0, 1.225, 0.02], turn: [0.2, 0, 0], solid: true });
  rig.star = group(trunk, 0, 1.12, 0.42);
  const ring = new TorusGeometry(0.036, 0.011, 10, 28);
  add(rig.star, ring, "#d9a441", { material: metal, at: [0, 0, 0.01], turn: [0, Math.PI / 2, 0] });
  add(rig.star, star(0.095), "#d9a441", { material: metal, at: [0, -0.125, 0.0], turn: [-0.12, 0, 0] });

  yield;
  // Head: wide below, with soft cheeks
  const skull = blob(0.74, 0.63, 0.63, { fine: 2, dent: 0.02, shape(p) {
    const low = smooth(0.35, -0.35, p.y);
    p.x *= 0.93 + 0.13 * low;
    p.z *= 0.98 + 0.06 * low;
    p.y *= p.y > 0 ? 0.96 : 0.92;
  } });
  yield;
  const face = group(head, 0, 0.5, 0.06);
  add(face, skull, coat.coat);
  add(face, pad(skull, (p, n) => Math.min(n.z - 0.02, 0.36 - Math.hypot((p.x - 0.3) / 0.8, (p.y - 0.15) / 0.98)), 0.02), coat.patch, { solid: false });
  yield;
  // A light stripe between the eyes
  add(face, pad(skull, (p, n) => Math.min(n.z * 0.7 - 0.1, 0.105 + 0.12 * smooth(0.25, -0.15, p.y) - Math.abs(p.x + 0.012), (p.y + 0.3) * 2, 0.42 - p.y), 0.026), coat.light, { solid: false });

  yield;
  // Muzzle of two cheeks, nose, mouth
  const muzzle = blob(0.35, 0.235, 0.27, { fine: 1.3, dent: 0.008, shape(p) {
    const cleft = Math.exp(-(p.x ** 2) / 0.0011) * smooth(0.06, -0.12, p.y) * smooth(0, 0.15, p.z);
    p.z -= cleft * 0.055;
    p.y += cleft * 0.055 + 0.03 * Math.exp(-(p.x ** 2) / 0.02) * smooth(0, 0.2, p.z);
    p.x *= 1 + 0.08 * smooth(0.1, -0.15, p.y);
    p.y += 0.035 * smooth(0.05, 0.35, Math.abs(p.x)) * smooth(0.12, -0.12, p.y);
  } });
  add(face, muzzle, coat.light, { at: [0, -0.17, 0.51] });
  add(face, blob(0.118, 0.084, 0.078, { fine: 0.7, dent: 0.003, shape(p) { p.x *= 1 + 0.22 * smooth(-0.07, 0.07, p.y); } }), coat.nose, { at: [0, -0.02, 0.775], material: gloss.nose });
  // A quiet smile: a thin roll pressed in on each side
  for (const s of [-1, 1]) {
    const line = [[0.012, -0.092], [0.045, -0.132], [0.1, -0.137], [0.15, -0.105], [0.178, -0.058]].map(([x, y]) => [s * x, y, Math.sqrt(1 - (x / 0.365) ** 2 - (y / 0.235) ** 2) * 0.27 - (x < 0.03 ? 0.03 : 0.002)]);
    add(face, roll(line, (t) => 0.0125 - 0.004 * t, { dent: 0.001, steps: 28, around: 10 }), "#6b4030", { at: [0, -0.17, 0.51], solid: false });
  }
  rig.jaw = group(face, 0, -0.235, 0.32);
  add(rig.jaw, blob(0.185, 0.085, 0.2, { fine: 0.8, dent: 0.006 }), coat.light, { at: [0, -0.075, 0.15] });
  add(rig.jaw, blob(0.162, 0.05, 0.178, { fine: 0.6, dent: 0 }), "#5b2620", { at: [0, -0.012, 0.15], solid: false });
  add(rig.jaw, blob(0.095, 0.035, 0.16, { fine: 0.6, dent: 0.003, shape(p) { p.y -= 0.02 * Math.exp(-(p.x ** 2) / 0.0004); } }), "#e58a78", { at: [0, 0.012, 0.17], solid: false });

  for (const s of [-1, 1]) {
    yield;
    const side = s > 0 ? coat.patch : coat.coat;
    // Small dark eyes; the lids are clay shells that turn over them
    const eye = group(face, s * 0.275, 0.075, 0.548);
    eye.rotation.y = s * 0.36;
    const ball = group(eye);
    add(ball, new SphereGeometry(0.096, 32, 24), "#1c1512", { material: gloss.eye });
    add(ball, new SphereGeometry(0.021, 12, 8), "#ffffff", { material: gloss.glint, at: [-0.027 - s * 0.011, 0.036, 0.07] });
    add(ball, new SphereGeometry(0.008, 10, 6), "#ffffff", { material: gloss.glint, at: [0.028, -0.026, 0.084] });
    const lid = group(eye), shell = new SphereGeometry(0.113, 32, 14, 0, Math.PI * 2, 0, Math.PI * 0.53);
    add(lid, knead(shell, { dent: 0.002 }), side, { solid: false, bare: true });
    const lash = [-1.25, -0.8, -0.4, 0, 0.4, 0.8, 1.25].map((a) => [Math.sin(a) * 0.113, -0.011, Math.cos(a) * 0.113]);
    add(lid, roll(lash, () => 0.0115, { dent: 0, steps: 24, around: 8 }), "#4a2c20", { solid: false });
    const under = new SphereGeometry(0.109, 32, 10, 0, Math.PI * 2, Math.PI * 0.79, Math.PI * 0.21);
    const lower = group(eye);
    add(lower, knead(under, { dent: 0.002 }), side, { solid: false, bare: true });
    rig.under.push(lower);
    rig.eyes.push(ball);
    rig.lids.push(lid);
    // The light spots above the eyes of so many dogs in Bengaluru
    const brow = add(face, blob(0.066, 0.036, 0.03, { fine: 0.6, dent: 0.004 }), s > 0 ? "#c98852" : coat.light, { at: [s * 0.265, 0.262, 0.545], turn: [-0.36, s * 0.36, s * -0.05], solid: false });
    (rig.brows ??= []).push(brow);

    yield;
    // Ears: a flat leaf, folded over at the tip
    const ear = group(face, s * 0.47, 0.37, -0.02);
    const leaf = blob(0.225, 0.4, 0.062, { fine: 1.25, dent: 0.01, shape(p) {
      const up = (p.y + 0.4) / 0.8;
      p.x *= 1.02 - 0.42 * smooth(0.35, 1, up);
      p.z += 0.09 * (p.x / 0.225) ** 2 * smooth(0, 0.4, up); // a shallow bowl
      const over = Math.max(0, p.y - 0.06), k = s > 0 ? 6.4 : 5.2; // the two are never alike
      if (over) {
        const a = over * k, r = 1 / k;
        const lift = p.z;
        p.y = 0.06 + Math.sin(a) * (r - lift);
        p.z = r - Math.cos(a) * (r - lift);
      }
      p.y += 0.3;
    } });
    add(ear, leaf, s > 0 ? coat.patch : coat.ear, { thin: (place, i) => 0.05 + 0.1 * smooth(0.1, 0.5, place.getY(i)) });
    add(ear, pad(leaf, (p, n) => Math.min(n.z * 0.8 - 0.2, 0.36 - Math.hypot(p.x / 0.36, (p.y - 0.2) / 0.52)), 0.012), coat.inner, { solid: false, thin: 0.16 });
    ear.rotation.set(0, s * -0.12, s * -0.62);
    rig.ears.push(ear);
  }

  yield* contactShade(root, parts);
  rig.rest = { ears: rig.ears.map((e) => e.rotation.clone()), head: head.position.clone() };
  return { root, rig, pet: kind };
}

/* ---------- Poses ---------- */

/** lid: 0 open, 1 shut. ear: up (+) or down (-). The rest are turns in radians. */
const POSE = Object.freeze({
  idle: { lid: 0, ear: 0, pitch: 0, roll: 0.03, jaw: 0, wag: 0.5, lift: 0, up: 0, brow: 0, cheek: 0 },
  listening: { lid: 0.02, ear: 0.3, pitch: -0.05, roll: 0.17, jaw: 0, wag: 0.25, lift: 0.03, up: 0, brow: 0.022, cheek: 0 },
  thinking: { lid: 0.18, ear: 0.08, pitch: -0.1, roll: -0.15, jaw: 0, wag: 0.12, lift: 0.01, up: 0.5, brow: 0.012, cheek: 0 },
  speaking: { lid: 0.12, ear: 0.1, pitch: -0.02, roll: 0.02, jaw: 0.2, wag: 0.6, lift: 0.01, up: 0, brow: 0.01, cheek: 0.1 },
  happy: { lid: 0.12, ear: 0.18, pitch: -0.09, roll: 0.08, jaw: 0.42, wag: 2.4, lift: 0.03, up: 0, brow: 0.018, cheek: 0.85 },
  resting: { lid: 1, ear: -0.3, pitch: 0.2, roll: 0.09, jaw: 0, wag: 0, lift: -0.07, up: 0, brow: -0.008, cheek: 0 },
});

/** Moves a figure toward its pose. `state` keeps the values between calls. */
function animate({ rig }, state, { pose, t, dt, look, level, still }) {
  const want = POSE[pose] ?? POSE.idle, ease = still ? 1 : 1 - Math.exp(-dt * 7);
  for (const key of Object.keys(want)) state[key] = (state[key] ?? want[key]) + (want[key] - (state[key] ?? want[key])) * ease;
  const slow = still ? 1 : 1 - Math.exp(-dt * 4.2), quick = still ? 1 : 1 - Math.exp(-dt * 10);
  state.x = (state.x ?? 0) + (look.x - (state.x ?? 0)) * slow;
  state.y = (state.y ?? 0) + (look.y - (state.y ?? 0)) * slow;
  state.ex = (state.ex ?? 0) + (look.x - (state.ex ?? 0)) * quick;
  state.ey = (state.ey ?? 0) + (look.y - (state.ey ?? 0)) * quick;
  state.level = (state.level ?? 0) + ((pose === "speaking" ? level : 0) - (state.level ?? 0)) * (still ? 1 : 1 - Math.exp(-dt * 18));
  state.wave = (state.wave ?? 0) + dt * (still ? 0 : state.wag * 5);

  const asleep = pose === "resting" ? 1 : 0, breath = still ? 0 : Math.sin(t * (asleep ? 1.15 : 1.75)), hop = pose === "happy" && !still ? Math.abs(Math.sin(t * 5.2)) : 0;
  // Breathing, and a slight stretch and settle when it is glad
  rig.trunk.scale.set(1 + breath * 0.006 - hop * 0.008, 1 + breath * 0.01 + hop * 0.018, 1 + breath * 0.012);
  rig.head.position.set(rig.rest.head.x, rig.rest.head.y + state.lift + breath * 0.012 + hop * 0.03, rig.rest.head.z + (asleep ? 0.05 : 0));
  rig.head.rotation.set(state.pitch - state.y * 0.16 + breath * 0.006, state.x * 0.42 * (1 - asleep), state.roll + (still ? 0 : Math.sin(t * 0.6) * 0.012));

  // A blink now and then, sometimes two
  let shut = state.lid;
  if (!still && !asleep) {
    const beat = t % 4.6, blink = Math.max(1 - Math.abs(beat - 0.11) / 0.1, t % 9.2 > 4.6 ? 1 - Math.abs(beat - 0.36) / 0.1 : 0, 0);
    shut = Math.max(shut, blink);
  }
  for (const lid of rig.lids) lid.rotation.x = -1.05 + shut * 2.05;
  for (const lower of rig.under) lower.rotation.x = -state.cheek * 0.62;
  for (const eye of rig.eyes) eye.rotation.set(-state.ey * 0.35 - state.up * 0.7, state.ex * 0.5, 0), eye.position.set(state.ex * 0.012, state.ey * 0.01 + state.up * 0.016, 0);
  rig.brows.forEach((brow, i) => (brow.position.y = 0.262 + state.brow + (pose === "thinking" && i ? 0.02 : 0)));
  const open = state.jaw * (pose === "speaking" ? 0.3 : 1) + state.level * 0.4;
  rig.jaw.rotation.x = open * 0.9;
  rig.jaw.position.y = -0.235 - open * 0.17;
  rig.ears.forEach((ear, i) => {
    const s = i ? 1 : -1, rest = rig.rest.ears[i];
    ear.rotation.z = rest.z + s * state.ear * 0.75 - state.x * 0.07 + (still ? 0 : Math.sin(t * 1.3 + i) * 0.015);
    ear.rotation.x = rest.x - state.ear * 0.3 + hop * 0.12;
  });
  rig.tail.rotation.set(0, Math.sin(state.wave * 2) * 0.12 * Math.min(1.6, state.wag), Math.sin(state.wave * 2) * 0.1 * Math.min(1.6, state.wag) - asleep * 0.35);
  rig.star.rotation.z = -state.x * 0.1 + (still ? 0 : Math.sin(t * 1.9) * 0.02);
}

/* ---------- The picture ---------- */

/** From where the sun stands: low, so the shadow is long. */
const SUN = new Vector3(-0.8, 0.66, 0.62).normalize(), CAST = new Vector3(-0.86, 0.42, 0.29).normalize();
const FLOOR = { x: -2.2, z: -3.1, w: 7.4, d: 5 };

/** The long shadow on the floor: the figure pressed flat along the light, then softened more the further it falls. */
function floorShadow(tint) {
  const target = new WebGLRenderTarget(640, 432, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
  const press = new ShaderMaterial({
    vertexShader: `uniform vec3 ray; uniform vec4 area;
void main() {
  vec4 p = modelMatrix * vec4(position, 1.0);
  vec2 at = p.xz - ray.xz / ray.y * max(p.y, 0.0);
  gl_Position = vec4((at - area.xy) / area.zw * 2.0 - 1.0, 0.0, 1.0);
}`,
    fragmentShader: "void main() { gl_FragColor = vec4(1.0); }",
    uniforms: { ray: { value: CAST }, area: { value: [FLOOR.x, FLOOR.z, FLOOR.w, FLOOR.d] } }, side: 2, depthTest: false, depthWrite: false,
  });
  const taps = Array.from({ length: 28 }, (_, i) => {
    const a = i * 2.399963, r = Math.sqrt((i + 0.5) / 28);
    return new Vector2(Math.cos(a) * r, Math.sin(a) * r);
  });
  const look = new ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    uniforms: { map: { value: target.texture }, taps: { value: taps }, tint: { value: new Color(tint) }, size: { value: new Vector2(FLOOR.w, FLOOR.d) }, area: { value: new Vector2(FLOOR.x, FLOOR.z) }, power: { value: 0.5 } },
    vertexShader: "varying vec2 at; void main() { vec4 p = modelMatrix * vec4(position, 1.0); at = p.xz; gl_Position = projectionMatrix * viewMatrix * p; }",
    fragmentShader: `uniform sampler2D map; uniform vec2 taps[28]; uniform vec3 tint; uniform vec2 size; uniform vec2 area; uniform float power; varying vec2 at;
float spot(vec2 c, vec2 r) { return exp(-dot((at - c) / r, (at - c) / r)); }
void main() {
  float away = max(0.0, dot(at - vec2(0.1, 0.2), normalize(vec2(0.86, -0.29))));
  float soft = 0.03 + away * 0.085, sum = 0.0;
  float turn = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * 6.2832;
  mat2 spin = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
  for (int i = 0; i < 28; i++) sum += texture2D(map, (at + spin * taps[i] * soft * vec2(1.0, 1.25) - area) / size).r;
  float fall = sum / 28.0 * mix(0.9, 0.0, smoothstep(0.1, 2.5, away));
  float touch = 0.55 * spot(vec2(0.0, 0.1), vec2(0.72, 0.5)) + 0.5 * (spot(vec2(-0.24, 0.6), vec2(0.2, 0.2)) + spot(vec2(0.24, 0.6), vec2(0.2, 0.2)) + spot(vec2(-0.63, 0.38), vec2(0.22, 0.26)) + spot(vec2(0.63, 0.38), vec2(0.22, 0.26)));
  float a = 1.0 - (1.0 - fall * power) * (1.0 - min(1.0, touch) * power * 0.9);
  gl_FragColor = vec4(tint, a);
  #include <colorspace_fragment>
}`,
  });
  const plane = new PlaneGeometry(FLOOR.w, FLOOR.d);
  plane.rotateX(-Math.PI / 2);
  const floor = new Mesh(plane, look);
  floor.position.set(FLOOR.x + FLOOR.w / 2, 0, FLOOR.z + FLOOR.d / 2);
  floor.renderOrder = -1;
  return {
    floor, look,
    update(renderer, scene, camera) {
      const { overrideMaterial, environment } = scene;
      floor.visible = false;
      Object.assign(scene, { overrideMaterial: press, environment: null });
      const shadows = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.shadowMap.autoUpdate = shadows;
      Object.assign(scene, { overrideMaterial, environment });
      floor.visible = true;
    },
    dispose() {
      target.dispose();
      press.dispose();
      look.dispose();
      plane.dispose();
    },
  };
}

/** Which part of the figure the camera shows. */
export const VIEWS = Object.freeze({
  hero: { fov: 24, from: [0.25, 1.75, 8.2], at: [0.25, 1.36, 0], height: 3.35 },
  portrait: { fov: 24, from: [0, 1.7, 7.4], at: [0, 1.4, 0], height: 3.2 },
  bust: { fov: 22, from: [0, 1.95, 7], at: [0, 1.72, 0], height: 2.2 },
});

/**
 * Everything around the figure: camera, sky, sun and shadows. `draw(options)` draws one picture. Also used by
 * scripts/render-companions.mjs for the still pictures.
 */
export async function createStudio(canvas, { pet = "dog", collar = "green", view = "portrait", dark = false, shadow = true, ratio = 1 } = {}) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power" });
  renderer.debug.checkShaderErrors = false; // asking for them stops the page until the chip answers
  renderer.setPixelRatio(ratio);
  renderer.setClearColor(0, 0);
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene(), frame = VIEWS[view] ?? VIEWS.portrait, camera = new PerspectiveCamera(frame.fov, 1, 1, 30);
  camera.position.set(...frame.from);
  camera.lookAt(...frame.at);
  camera.updateMatrixWorld();
  const sun = new DirectionalLight(), rim = new DirectionalLight(), sky = new HemisphereLight();
  sun.position.copy(SUN).multiplyScalar(6).add(new Vector3(0, 1.2, 0));
  sun.target.position.set(0, 1.2, 0);
  rim.position.set(3.2, 3.4, -4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.radius = 5;
  sun.shadow.normalBias = 0.035;
  Object.assign(sun.shadow.camera, { left: -1.6, right: 1.6, top: 1.8, bottom: -1.6, near: 1, far: 11 });
  scene.add(sun, sun.target, rim, sky);

  const heights = clayHeights(), shared = { heights: { value: heights }, bump: { value: 0.0105 }, prints: { value: 0.78 }, rimTint: { value: new Color() }, sunView: { value: new Vector3() }, rimView: { value: new Vector3() } };
  const materials = {
    clay: clayMaterial(shared),
    metal: new MeshStandardMaterial({ color: "#e0a63f", metalness: 0.75, roughness: 0.32 }),
    gloss: {
      eye: new MeshStandardMaterial({ color: "#1a120e", roughness: 0.12, envMapIntensity: 0.9 }),
      nose: new MeshStandardMaterial({ color: "#38221a", roughness: 0.42 }),
      glint: new MeshStandardMaterial({ color: "#ffffff", emissive: "#fff6e4", emissiveIntensity: 1 }),
    },
  };
  let floor = shadow ? floorShadow("#4a3426") : null;
  if (floor) scene.add(floor.floor);

  let figureNow = null, state = {};
  async function setPet(kind, color = collar) {
    const next = await inSlices(buildCompanion(kind, { collar: color, materials }));
    if (figureNow) {
      scene.remove(figureNow.root);
      figureNow.root.traverse((o) => o.geometry?.dispose());
    }
    figureNow = next;
    scene.add(figureNow.root);
    state = {};
  }
  await setPet(pet, collar);

  function setLight(night) {
    const generator = new PMREMGenerator(renderer), painted = duskSky(night);
    scene.environment?.dispose();
    scene.environment = generator.fromEquirectangular(painted).texture;
    painted.dispose();
    generator.dispose();
    scene.environmentIntensity = night ? 0.62 : 0.72;
    sun.color.set(night ? "#ffe0bd" : "#ffe9cc");
    sun.intensity = night ? 1.75 : 2.55;
    rim.color.set(night ? "#ff9a48" : "#ffd9a6");
    rim.intensity = night ? 3.0 : 1.1;
    sky.color.set(night ? "#7fb0b4" : "#d6e6e3");
    sky.groundColor.set(night ? "#4a3a34" : "#cda888");
    sky.intensity = night ? 0.75 : 0.7;
    shared.bump.value = night ? 0.0075 : 0.0105; // the low light would make every print stand out
    shared.rimTint.value.set(night ? "#ffb066" : "#ffe2bd").multiplyScalar(night ? 1.05 : 0.35);
    if (floor) {
      floor.look.uniforms.tint.value.set(night ? "#050403" : "#5a3c28");
      floor.look.uniforms.power.value = night ? 0.72 : 0.5;
    }
  }
  setLight(dark);
  shared.sunView.value.copy(SUN).transformDirection(camera.matrixWorldInverse);
  shared.rimView.value.set(0.9, 0.42, 0.1).transformDirection(camera.matrixWorldInverse);

  return {
    renderer, scene, camera, setPet, setLight,
    size(width, height) {
      const aspect = width / height, tall = frame.height, distance = camera.position.z;
      camera.aspect = aspect;
      // The whole height always fits; a narrow picture steps back until the figure's width fits as well.
      const need = Math.max(tall, (view === "bust" ? 1.9 : 2.35) / aspect);
      camera.fov = (Math.atan(need / 2 / distance) * 360) / Math.PI;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    },
    draw({ pose = "idle", t = 0, dt = 0.033, look = { x: 0, y: 0 }, level = 0, still = false } = {}) {
      animate(figureNow, state, { pose, t, dt, look, level, still });
      scene.updateMatrixWorld();
      floor?.update(renderer, scene, camera);
      renderer.render(scene, camera);
    },
    destroy() {
      floor?.dispose();
      figureNow?.root.traverse((o) => o.geometry?.dispose());
      heights.dispose();
      scene.environment?.dispose();
      renderer.dispose();
    },
  };
}

/**
 * The live companion in `host`, over the still picture that is already there: resolves with null when it cannot be
 * drawn (the picture then stays), or { pose(name), level(0..1), greet(), pet(kind, collar), destroy() }.
 */
export async function mountCompanion(host, { pet = "dog", collar = "green", view = "portrait" } = {}) {
  if (!host) return null;
  const canvas = document.createElement("canvas"), still = stillness();
  canvas.setAttribute("aria-hidden", "true");
  let studio;
  try {
    studio = await createStudio(canvas, { pet, collar, view, dark: theme() === "dark", ratio: Math.min(devicePixelRatio || 1, 1.5) });
  } catch {
    return null;
  }
  let raf = 0, last = 0, shown = true, held = false, ready = false, over = false, sized = false, pose = "idle", loud = 0, glad = 0;
  const look = { x: 0, y: 0 };

  function draw(now) {
    raf = 0;
    if (over || !shown || held || !sized || document.hidden) return;
    if (last && now - last < FRAME_MS - 4 && !still.matches) return wake();
    const dt = last ? Math.min(0.06, (now - last) / 1000) : 0.033;
    last = now;
    studio.draw({ pose: glad > now ? "happy" : pose, t: now / 1000, dt, look: still.matches ? { x: 0, y: 0 } : look, level: loud, still: still.matches });
    host.dataset.rendered = "true";
    if (!still.matches) wake();
  }
  function wake() {
    if (ready && !raf && !over && shown && !held && !document.hidden) raf = requestAnimationFrame(draw);
  }
  const resize = () => {
    const { clientWidth: w, clientHeight: h } = host;
    sized = w > 0 && h > 0;
    if (!sized) return;
    studio.size(w, h);
    last = 0;
    if (ready && !document.hidden) draw(performance.now()); // at once: a new size clears the picture
  };
  // It looks where the pointer is, from anywhere on the page; on a touch screen it looks ahead.
  const follow = (event) => {
    if (event.pointerType === "touch") return;
    const box = host.getBoundingClientRect(), x = (event.clientX - box.left - box.width / 2) / (innerWidth * 0.5), y = (box.top + box.height * 0.38 - event.clientY) / (innerHeight * 0.6);
    look.x = Math.max(-1, Math.min(1, x));
    look.y = Math.max(-1, Math.min(1, y));
  };
  const ahead = () => Object.assign(look, { x: 0, y: 0 });
  const back = () => {
    last = 0;
    wake();
  };
  const gone = (event) => {
    event.preventDefault();
    over = true;
    delete host.dataset.rendered; // the picture comes back
  };
  host.append(canvas);
  const sizes = new ResizeObserver(resize), sight = new IntersectionObserver(([entry]) => {
    shown = Boolean(entry?.isIntersecting);
    back();
  });
  sizes.observe(host);
  sight.observe(host);
  addEventListener("pointermove", follow, { passive: true });
  document.documentElement.addEventListener("pointerleave", ahead);
  document.addEventListener("visibilitychange", back);
  still.addEventListener("change", back);
  canvas.addEventListener("webglcontextlost", gone);
  const relight = () => {
    studio.setLight(theme() === "dark");
    back();
  };
  addEventListener("vigilia:theme", relight);
  resize();
  try {
    await studio.renderer.compileAsync(studio.scene, studio.camera); // beside the page, which stays quick meanwhile
  } catch {
    /* it is prepared with the first picture instead */
  }
  ready = true;
  wake();

  return {
    pose(name) {
      pose = POSES.includes(name) ? name : "idle";
      back();
    },
    level(value) {
      loud = Math.max(0, Math.min(1, value || 0));
    },
    /** Stands still while another 3D picture on the page is the one being looked at. */
    hold(yes) {
      if (held === yes) return;
      held = yes;
      back();
    },
    /** Glad for a moment, when somebody presses it. */
    greet() {
      if (still.matches || pose !== "idle") return;
      glad = performance.now() + 1700;
    },
    async pet(kind, color) {
      await studio.setPet(kind, color);
      back();
    },
    destroy() {
      over = true;
      cancelAnimationFrame(raf);
      sizes.disconnect();
      sight.disconnect();
      removeEventListener("pointermove", follow);
      document.documentElement.removeEventListener("pointerleave", ahead);
      document.removeEventListener("visibilitychange", back);
      still.removeEventListener("change", back);
      removeEventListener("vigilia:theme", relight);
      studio.destroy();
      canvas.remove();
      delete host.dataset.rendered;
    },
  };
}
