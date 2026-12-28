/**
 * The clay companions. Every pet is built here from the same few hand-made parts: pressed blobs, rolled sausages and
 * thin pads of another colour pushed on top. No model is downloaded and nothing is a photograph: shapes, fingerprints,
 * shade and light are worked out by this file.
 *
 *   buildCompanion("dog", { collar }) -> { root, rig, ... }   the figure alone
 *   mountCompanion(host, { pet, collar }) -> { pose, act, level, look, destroy }   a live picture, or null without WebGL
 *
 * Acts (acts.js) are play: laughing, crying, a jump. A pose only shows what the assistant really does; the page says which one (see pages/*.js). It draws at most 30 times
 * a second, only on screen, and once only when movement is not wanted (ui/graphics.js).
 */

import {
  BufferAttribute, Color, DirectionalLight, ExtrudeGeometry, Group, HalfFloatType, HemisphereLight, LinearFilter,
  Matrix4, Mesh, MeshStandardMaterial, NeutralToneMapping, PCFShadowMap, PMREMGenerator, PerspectiveCamera,
  PlaneGeometry, Scene, ShaderMaterial, Shape, SphereGeometry, TorusGeometry, Vector2, Vector3, Vector4, WebGLRenderTarget,
  WebGLRenderer,
} from "/vendor/three/three.js";
import { blob, clayHeights, clayMaterial, duskSky, knead, nextSeed, noise, resetSeeds, roll, smooth, softNormals } from "./clay.js";
import { ACTS, LOOPS, PARTS, flight } from "./acts.js";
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

/** Colours of each pet: coat, second coat, light parts, the inside of the ears, and what else it has. */
const COATS = Object.freeze({
  dog: { coat: "#dfb588", patch: "#96644a", light: "#f8ecda", ear: "#a9744f", inner: "#efb7a0", nose: "#3a241c" },
  cat: { coat: "#aaa39b", stripe: "#746c67", light: "#f8efe3", inner: "#e8a898", nose: "#c97a6c" },
  rabbit: { coat: "#ecd9c0", patch: "#d9bd9c", light: "#fdf6ea", inner: "#ecab9b", nose: "#c97868" },
  parrot: { coat: "#86b35c", patch: "#4f8446", wing: "#6a9e4e", light: "#e6e3a4", inner: "#dd8a78", beak: "#dd7350", beakLow: "#b5553c", long: true },
  owl: { coat: "#ae8a68", patch: "#7c5b45", wing: "#94704f", light: "#f5e7d0", drops: "#a57f5d", lid: "#cba680", beak: "#dda24b", beakLow: "#b97f34" },
});

export const COMPANIONS = Object.freeze(Object.keys(COATS));

/** Everything that moves, with its place at rest. */
function figure(height) {
  const group = (parent, x = 0, y = 0, z = 0) => {
    const g = new Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  };
  const root = new Group(), trunk = group(root), head = group(root, 0, height, 0.02);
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
      const shade = (1 - Math.max(0.12, open)) * (bare === true ? 0.3 : bare || 1);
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
  const kind = COATS[pet] ? pet : "dog", coat = COATS[kind], build = BUILD[kind], { root, trunk, head, group } = figure(build.head), parts = [], rig = { root, trunk, head, ears: [], lids: [], under: [], eyes: [], brows: [], wings: [], legs: [], feet: [], jaw: null, tail: null };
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
  const kit = { add, group, rig, coat, gloss, root, trunk, face: group(head, 0, 0.5, 0.06) };

  yield* (build.bird ? perched : seated)(kit, build);

  yield;
  // Collar and star
  const [neckY, neck] = build.neck, band = new TorusGeometry(neck, 0.062, 18, 72);
  band.rotateX(Math.PI / 2);
  add(trunk, knead(band, { dent: 0.008, shape(p) { p.y *= 1.25; p.z *= 1.06; } }), CLAY_COLLARS[collar] ?? CLAY_COLLARS.green, { at: [0, neckY, 0.02], turn: [0.2, 0, 0], solid: true });
  rig.star = group(trunk, 0, neckY - 0.105, neck + 0.055);
  const ring = new TorusGeometry(0.036, 0.011, 10, 28);
  add(rig.star, ring, "#d9a441", { material: metal, at: [0, 0, 0.01], turn: [0, Math.PI / 2, 0] });
  add(rig.star, star(0.095), "#d9a441", { material: metal, at: [0, -0.125, 0.0], turn: [-0.12, 0, 0] });

  yield;
  yield* HEADS[kind](kit);
  props(kit);

  yield* contactShade(root, parts);
  rig.rest = { ears: rig.ears.map((e) => e.rotation.clone()), wings: rig.wings.map((w) => w.rotation.clone()), brows: rig.brows.map((b) => b.position.y), head: head.position.clone() };
  return { root, rig, pet: kind, feet: build.feet };
}

/** What an act brings along: tears of blue clay, small stars for a dizzy head, and a butterfly. Hidden until then. */
function props({ add, group, rig, gloss, face }) {
  const drop = new SphereGeometry(0.05, 14, 10), { position } = drop.attributes;
  for (let i = 0; i < position.count; i++) if (position.getY(i) > 0) position.setXYZ(i, position.getX(i) * (1 - position.getY(i) * 13), position.getY(i) * 1.9, position.getZ(i) * (1 - position.getY(i) * 13));
  drop.computeVertexNormals();
  rig.tears = Array.from({ length: 12 }, () => add(face, drop, "", { material: gloss.tear }));
  rig.stars = Array.from({ length: 5 }, () => add(face, star(0.07), "", { material: gloss.star }));
  rig.fly = group(face);
  add(rig.fly, new SphereGeometry(0.03, 10, 8), "", { material: gloss.nose }).scale.set(0.7, 0.7, 2.2);
  rig.flaps = [-1, 1].map((s) => {
    const flap = group(rig.fly);
    for (const [z, size] of [[0.045, 0.085], [-0.05, 0.06]]) add(flap, new SphereGeometry(size, 14, 10), "", { material: gloss.wing, at: [s * size * 1.05, 0, z] }).scale.y = 0.16;
    return flap;
  });
  for (const thing of [...rig.tears, ...rig.stars, rig.fly]) thing.visible = false;
}

/** Sizes: where the head sits, the collar [height, radius], and where the feet touch the floor [x, z, width, depth]. */
const PAWS = [[0.24, 0.6, 0.2, 0.2], [0.63, 0.38, 0.22, 0.26]], CLAWS = [[0.24, 0.3, 0.2, 0.26], [0, 0, 0.4, 0.4]];
const BUILD = Object.freeze({
  dog: { head: 1.36, neck: [1.225, 0.365], scale: [1, 1, 1], feet: PAWS },
  cat: { head: 1.3, neck: [1.17, 0.335], scale: [0.88, 0.955, 0.94], feet: PAWS },
  rabbit: { head: 1.12, neck: [1.01, 0.36], scale: [0.98, 0.83, 0.98], long: 1.35, feet: PAWS },
  parrot: { bird: true, head: 1.32, neck: [1.24, 0.43], scale: [0.96, 0.95, 0.95], feet: CLAWS },
  owl: { bird: true, head: 1.24, neck: [1.18, 0.5], scale: [1.08, 0.9, 1], feet: CLAWS },
});

/** Body of a pet that sits on four paws. */
function* seated({ add, group, rig, coat, root, trunk }, { scale, long = 1 }) {
  const sits = group(trunk), stands = group(root);
  sits.scale.set(...scale);
  stands.scale.set(...scale);
  // Body: a pear, leaning back a little, with a light bib
  const pear = blob(0.6, 0.76, 0.53, { fine: 1.5, dent: 0.02, shape(p) {
    const up = p.y / 0.76, slim = 1 - 0.3 * smooth(-0.1, 1, up) + 0.07 * smooth(0.1, -0.8, up);
    p.x *= slim;
    p.z = p.z * slim - 0.15 * (0.5 - up * 0.5);
    if (p.y < -0.5) p.y = -0.5 + (p.y + 0.5) * 0.55;
  } });
  add(sits, pear, coat.coat, { at: [0, 0.66, 0] });
  add(sits, pad(pear, (p, n) => Math.min(n.z * 1.1 - 0.42, 0.62 - Math.hypot(p.x / 0.62, (p.y - 0.12) / 0.92))), coat.light, { at: [0, 0.66, 0], solid: false });

  for (const s of [-1, 1]) {
    yield;
    // Haunch and hind foot
    add(sits, blob(0.29, 0.4, 0.44, { dent: 0.018, shape(p) { p.x *= 1 - 0.2 * smooth(0, 0.4, p.y); p.z += p.y * 0.12; } }), coat.coat, { at: [s * 0.47, 0.4, -0.03], turn: [0.1, s * 0.25, s * -0.12] });
    const foot = group(stands, s * 0.52, 0.05, 0.12), leg = group(stands, s * 0.23, 0.95, 0.26);
    rig.feet.push(foot);
    rig.legs.push(leg);
    add(foot, blob(0.185, 0.145, 0.3 * long, { shape: toes(0.062) }), coat.light, { at: [s * 0.08, 0.05, 0.24 + (long - 1) * 0.2], turn: [0, s * 0.42, 0] });
    // Front leg and paw, lifted from the shoulder
    add(leg, roll([[0, 0, 0], [s * 0.015, -0.35, 0.16], [s * 0.005, -0.79, 0.24]], (t) => 0.15 - 0.012 * t + 0.02 * smooth(0.75, 1, t), { dent: 0.01, around: 28 }), coat.coat, { bare: 0.45 });
    add(leg, blob(0.182, 0.15, 0.235, { shape: toes(0.06) }), coat.light, { at: [s * 0.005, -0.845, 0.32], turn: [0, s * 0.1, 0] });
  }

  yield;
  // Tail, from behind to one side
  rig.tail = group(sits, 0.16, 0.24, -0.5);
  if (long > 1) return void add(rig.tail, blob(0.23, 0.22, 0.2, { dent: 0.035 }), coat.light, { at: [0.36, 0.06, -0.02] });
  const curl = coat.stripe, path = curl ? [[0, 0, 0], [0.42, -0.08, -0.08], [0.86, 0.06, 0], [0.98, 0.5, 0.04], [0.8, 0.86, 0.06], [0.98, 1.12, 0.08]] : [[0, 0, 0], [0.36, -0.02, -0.12], [0.68, 0.16, -0.08], [0.8, 0.5, 0], [0.68, 0.78, 0.06]];
  const tail = roll(path, (t) => (curl ? 0.09 + 0.015 * Math.sin(t * Math.PI) : 0.105 + 0.03 * Math.sin(t * Math.PI) - 0.02 * t), { dent: 0.01, around: 24 });
  add(rig.tail, tail, coat.coat);
  add(rig.tail, pad(tail, curl ? (p) => Math.max(p.y - 0.94, 0.05 - Math.abs(p.y - 0.72), 0.05 - Math.abs(p.y - 0.46), 0.05 - Math.abs(p.y - 0.2) - (p.x < 0.7)) * 1.3 : (p) => (p.y - 0.52) * 1.3 + noise(p.x * 9, 1, p.z * 9) * 0.05, 0.014), curl ?? coat.light, { solid: false });
}

/** Body of a bird: an egg on two feet, with wings of three layered feathers. */
function* perched({ add, group, rig, coat, root, trunk }, { scale }) {
  const sits = group(trunk);
  sits.scale.set(...scale);
  const egg = blob(0.64, 0.8, 0.56, { fine: 1.5, dent: 0.02, shape(p) {
    const up = p.y / 0.8;
    p.x *= 1 - 0.24 * smooth(-0.1, 1, up);
    p.z = p.z * (1 - 0.18 * smooth(0, 1, up)) - 0.08 * (0.5 - up * 0.5);
    if (p.y < -0.45) p.y = -0.45 + (p.y + 0.45) * 0.7;
  } });
  add(sits, egg, coat.coat, { at: [0, 0.79, 0] });
  const belly = pad(egg, (p, n) => Math.min(n.z * 1.1 - 0.35, 0.72 - Math.hypot(p.x / 0.66, (p.y + 0.02) / 1.02)));
  add(sits, belly, coat.light, { at: [0, 0.79, 0], solid: false });
  yield;
  // An owl's breast: small pressed drops in rows
  if (coat.drops) for (const [row, many] of [[0, 4], [1, 5], [2, 4], [3, 3]]) for (let i = 0; i < many; i++) {
    const x = (i - (many - 1) / 2) * 0.175, y = 0.2 - row * 0.17;
    add(sits, blob(0.034, 0.05, 0.018, { fine: 0.5, dent: 0.003 }), coat.drops, { at: [x, 0.79 + y, front(egg, x, y) + 0.018], turn: [y * -0.6, x * 1.3, 0], solid: false });
  }
  for (const s of [-1, 1]) {
    yield;
    const wing = group(sits, s * 0.53, 1.19, -0.02);
    [[0.1, 0.5, 0.3, coat.patch, 0], [0.085, 0.36, 0.27, coat.wing, 1], [0.075, 0.22, 0.23, coat.coat, 2]].forEach(([x, y, z, color, layer]) => add(wing, blob(x, y, z, { fine: 1.2, dent: 0.012, shape(p) {
      const down = smooth(0.1, -1, p.y / y);
      p.z = p.z * (1 - 0.45 * down) - 0.12 * down;
      p.y -= 0.028 * Math.abs(Math.sin(p.z * 15)) * down;
    } }), color, { at: [s * layer * 0.032, -y + 0.04, 0.01 * layer] }));
    wing.rotation.set(0.1, s * 0.14, s * 0.17);
    rig.wings.push(wing);
    // Three toes to the front, short and round
    for (const [turn, far] of [[-0.42, 0.24], [0, 0.29], [0.42, 0.24]]) {
      const a = turn + s * 0.16;
      add(root, roll([[s * 0.25, 0.1, 0.14], [s * 0.25 + Math.sin(a) * far * 0.6, 0.095, 0.2 + Math.cos(a) * far * 0.6], [s * 0.25 + Math.sin(a) * far, 0.055, 0.2 + Math.cos(a) * far]], (t) => 0.068 - 0.014 * t, { dent: 0.005, steps: 20, around: 16 }), coat.beak);
    }
  }
  yield;
  rig.tail = group(sits, 0.1, 0.42, -0.42);
  const feathers = coat.long ? [[0.3, -0.14, 0.1, 0.52, -1.02, coat.patch], [0.24, -0.02, 0.09, 0.42, -0.82, coat.wing]] : [[0.1, -0.16, 0.2, 0.26, -0.3, coat.patch], [-0.16, -0.16, 0.2, 0.26, 0.2, coat.patch]];
  for (const [x, y, wide, tall, turn, color] of feathers) add(rig.tail, blob(wide, tall, 0.055, { dent: 0.008 }), color, { at: [x, y, 0], turn: [0.25, 0, -turn + (coat.long ? Math.PI : 0)] });
}

/** How far to the front a shape reaches at (x, y): things are pressed on there. */
function front(geometry, x, y) {
  const { array } = geometry.attributes.position;
  let best = 9, z = 0;
  for (let i = 0; i < array.length; i += 3) {
    const d = (array[i] - x) ** 2 + (array[i + 1] - y) ** 2;
    if (array[i + 2] > 0 && d < best) [best, z] = [d, array[i + 2]];
  }
  return z;
}

/** Muzzle of two cheeks, nose, mouth and jaw. `size` 1 is the dog's; `y` its height on the face, `z` the face there. */
function* snout({ add, group, rig, coat, gloss, face }, { size = 1, y = -0.17, z = 0.62, nose = [0.118, 0.084, 0.078] } = {}) {
  const part = group(face, 0, y + 0.17 * size, size === 1 ? 0 : z - 0.62 * size);
  part.scale.setScalar(size);
  const muzzle = blob(0.35, 0.235, 0.27, { fine: 1.3, dent: 0.008, shape(p) {
    const cleft = Math.exp(-(p.x ** 2) / 0.0011) * smooth(0.06, -0.12, p.y) * smooth(0, 0.15, p.z);
    p.z -= cleft * 0.055;
    p.y += cleft * 0.055 + 0.03 * Math.exp(-(p.x ** 2) / 0.02) * smooth(0, 0.2, p.z);
    p.x *= 1 + 0.08 * smooth(0.1, -0.15, p.y);
    p.y += 0.035 * smooth(0.05, 0.35, Math.abs(p.x)) * smooth(0.12, -0.12, p.y);
  } });
  add(part, muzzle, coat.light, { at: [0, -0.17, 0.51] });
  add(part, blob(...nose, { fine: 0.7, dent: 0.003, shape(p) { p.x *= 1 + 0.22 * smooth(-0.07, 0.07, p.y); } }), coat.nose, { at: [0, -0.02, 0.775 - (0.078 - nose[2])], ...(size === 1 && { material: gloss.nose }) });
  // A quiet smile: a thin roll pressed in on each side
  for (const s of [-1, 1]) {
    const line = [[0.012, -0.092], [0.045, -0.132], [0.1, -0.137], [0.15, -0.105], [0.178, -0.058]].map(([x, up]) => [s * x, up, Math.sqrt(1 - (x / 0.365) ** 2 - (up / 0.235) ** 2) * 0.27 - (x < 0.03 ? 0.03 : 0.002)]);
    add(part, roll(line, (t) => 0.0125 - 0.004 * t, { dent: 0.001, steps: 28, around: 10 }), "#6b4030", { at: [0, -0.17, 0.51], solid: false });
  }
  rig.jaw = group(part, 0, -0.235, 0.32);
  add(rig.jaw, blob(0.185, 0.085, 0.2, { fine: 0.8, dent: 0.006 }), coat.light, { at: [0, -0.075, 0.15] });
  add(rig.jaw, blob(0.162, 0.05, 0.178, { fine: 0.6, dent: 0 }), "#5b2620", { at: [0, -0.012, 0.15], solid: false });
  add(rig.jaw, blob(0.095, 0.035, 0.16, { fine: 0.6, dent: 0.003, shape(p) { p.y -= 0.02 * Math.exp(-(p.x ** 2) / 0.0004); } }), "#e58a78", { at: [0, 0.012, 0.17], solid: false });
  return part;
}

/** A bird's beak: a hooked upper half that stays and a lower half that moves. */
function beak({ add, group, rig, coat, face }, { size, y, z }) {
  const part = group(face, 0, y, z);
  part.scale.setScalar(size);
  add(part, blob(0.15, 0.17, 0.2, { fine: 1, dent: 0.006, shape(p) {
    const out = smooth(-0.05, 0.2, p.z);
    p.x *= 1 - 0.5 * out;
    p.y = p.y * (1 - 0.35 * out) - 0.17 * out * out;
  } }), coat.beak, { at: [0, 0, 0.06] });
  rig.jaw = group(part, 0, -0.235, 0.02);
  add(rig.jaw, blob(0.095, 0.07, 0.12, { fine: 0.8, dent: 0.004 }), coat.beakLow, { at: [0, 0.11, 0.08] });
}

/** An eye with its lids: clay shells that turn over a small dark ball. */
function eye({ add, group, rig, gloss, face }, { s, at, turn, size = 1, lid: color, brow = null, dark = "#4a2c20" }) {
  const socket = group(face, ...at);
  socket.rotation.y = s * turn;
  socket.scale.setScalar(size);
  const ball = group(socket);
  add(ball, new SphereGeometry(0.096, 32, 24), "#1c1512", { material: gloss.eye });
  add(ball, new SphereGeometry(0.021, 12, 8), "#ffffff", { material: gloss.glint, at: [-0.027 - s * 0.011, 0.036, 0.07] });
  add(ball, new SphereGeometry(0.008, 10, 6), "#ffffff", { material: gloss.glint, at: [0.028, -0.026, 0.084] });
  const lid = group(socket), shell = new SphereGeometry(0.113, 32, 14, 0, Math.PI * 2, 0, Math.PI * 0.53);
  add(lid, knead(shell, { dent: 0.002 }), color, { solid: false, bare: true });
  const lash = [-1.25, -0.8, -0.4, 0, 0.4, 0.8, 1.25].map((a) => [Math.sin(a) * 0.113, -0.011, Math.cos(a) * 0.113]);
  add(lid, roll(lash, () => 0.0115, { dent: 0, steps: 24, around: 8 }), dark, { solid: false });
  const lower = group(socket);
  add(lower, knead(new SphereGeometry(0.109, 32, 10, 0, Math.PI * 2, Math.PI * 0.6, Math.PI * 0.4), { dent: 0.002 }), color, { solid: false, bare: true });
  rig.under.push(lower);
  rig.eyes.push(ball);
  rig.lids.push(lid);
  if (brow) rig.brows.push(add(face, blob(0.066, 0.036, 0.03, { fine: 0.6, dent: 0.004 }), brow.color, { at: brow.at, turn: [-0.36, s * turn, s * -0.05], solid: false }));
}

/** An ear: a flat leaf with a shallow bowl. `narrow` is how thin the tip gets, `fold` bends it over above that height. */
function leaf(wide, tall, thick, { narrow = 0.42, from = 0.35, fold = null, k = 5, up: raise = tall * 0.75 } = {}) {
  return blob(wide, tall, thick, { fine: 1.25, dent: 0.01, shape(p) {
    const up = (p.y + tall) / (tall * 2);
    p.x *= 1.02 - narrow * smooth(from, 1, up);
    p.z += 0.09 * (p.x / wide) ** 2 * smooth(0, 0.4, up);
    const over = fold === null ? 0 : Math.max(0, p.y - fold);
    if (over) {
      const a = over * k, r = 1 / k, lift = p.z;
      p.y = fold + Math.sin(a) * (r - lift);
      p.z = r - Math.cos(a) * (r - lift);
    }
    p.y += raise;
  } });
}

const HEADS = {
  * dog(kit) {
    const { add, group, rig, coat, face } = kit;
    // Wide below, with soft cheeks
    const skull = blob(0.74, 0.63, 0.63, { fine: 2, dent: 0.02, shape(p) {
      const low = smooth(0.35, -0.35, p.y);
      p.x *= 0.93 + 0.13 * low;
      p.z *= 0.98 + 0.06 * low;
      p.y *= p.y > 0 ? 0.96 : 0.92;
    } });
    yield;
    add(face, skull, coat.coat);
    add(face, pad(skull, (p, n) => Math.min(n.z - 0.02, 0.36 - Math.hypot((p.x - 0.3) / 0.8, (p.y - 0.15) / 0.98)), 0.02), coat.patch, { solid: false });
    yield;
    // A light stripe between the eyes
    add(face, pad(skull, (p, n) => Math.min(n.z * 0.7 - 0.1, 0.105 + 0.12 * smooth(0.25, -0.15, p.y) - Math.abs(p.x + 0.012), (p.y + 0.3) * 2, 0.42 - p.y), 0.026), coat.light, { solid: false });
    yield;
    yield* snout(kit);
    for (const s of [-1, 1]) {
      yield;
      // The light spots above the eyes of so many dogs in Bengaluru
      eye(kit, { s, at: [s * 0.275, 0.075, 0.548], turn: 0.36, lid: s > 0 ? coat.patch : coat.coat, brow: { color: s > 0 ? "#c98852" : coat.light, at: [s * 0.265, 0.262, 0.545] } });
      yield;
      // Ears folded over at the tip; the two are never alike
      const ear = group(face, s * 0.47, 0.37, -0.02), flap = leaf(0.225, 0.4, 0.062, { fold: 0.06, k: s > 0 ? 6.4 : 5.2 });
      add(ear, flap, s > 0 ? coat.patch : coat.ear, { thin: (place, i) => 0.05 + 0.1 * smooth(0.1, 0.5, place.getY(i)) });
      add(ear, pad(flap, (p, n) => Math.min(n.z * 0.8 - 0.2, 0.36 - Math.hypot(p.x / 0.36, (p.y - 0.2) / 0.52)), 0.012), coat.inner, { solid: false, thin: 0.16 });
      ear.rotation.set(0, s * -0.12, s * -0.62);
      rig.ears.push(ear);
    }
  },

  * cat(kit) {
    const { add, group, rig, coat, face } = kit;
    const skull = blob(0.73, 0.57, 0.58, { fine: 2, dent: 0.018, shape(p) {
      p.x *= 0.95 + 0.1 * Math.exp(-(((p.y + 0.14) / 0.2) ** 2)); // full cheeks
      p.y *= p.y > 0 ? 0.95 : 0.94;
    } });
    yield;
    add(face, skull, coat.coat);
    // The light half of the face, and a tabby's lines on the brow and the cheeks
    add(face, pad(skull, (p, n) => Math.min(n.z * 0.9 - 0.1, 0.44 - Math.hypot(p.x / 0.92, (p.y + 0.36) / 0.86), 0.3 - p.y + Math.abs(p.x) * -0.6), 0.018), coat.light, { solid: false });
    yield;
    add(face, pad(skull, (p, n) => Math.max(
      ...[-0.15, 0, 0.15].map((x) => Math.min(0.045 - Math.abs(p.x - x * (1 + (p.y - 0.25))), p.y - (x ? 0.27 : 0.2), n.z + 0.35)),
      ...[-0.02, -0.17].map((y) => Math.min(0.04 - Math.abs(p.y - y + (Math.abs(p.x) - 0.6) * 0.25), Math.abs(p.x) - 0.56, n.z + 0.3)),
    ) * 1.3, 0.016), coat.stripe, { solid: false });
    yield* snout(kit, { size: 0.66, y: -0.13, z: front(skull, 0, -0.13), nose: [0.085, 0.056, 0.05] });
    for (const s of [-1, 1]) {
      yield;
      for (const up of [-0.03, 0.035]) add(face, roll([[s * 0.2, -0.15 + up, 0.62], [s * 0.42, -0.13 + up * 1.8, 0.68], [s * 0.7, -0.15 + up * 3, 0.6]], (t) => 0.0085 - 0.005 * t, { dent: 0, steps: 16, around: 8 }), "#fff6e8", { solid: false, bare: true });
      eye(kit, { s, at: [s * 0.285, 0.055, front(skull, s * 0.285, 0.055) - 0.045], turn: 0.42, size: 1.08, lid: coat.coat, brow: { color: coat.stripe, at: [s * 0.29, 0.25, front(skull, s * 0.29, 0.25) + 0.004] }, dark: "#453c38" });
      yield;
      const ear = group(face, s * 0.42, 0.34, -0.04), flap = leaf(0.27, 0.29, 0.075, { narrow: 0.56, from: 0.05, up: 0.16 });
      add(ear, flap, coat.coat, { thin: 0.08 });
      add(ear, pad(flap, (p, n) => Math.min(n.z * 0.8 - 0.2, 0.32 - Math.hypot(p.x / 0.5, (p.y - 0.1) / 0.62)), 0.012), coat.inner, { solid: false, thin: 0.16 });
      ear.rotation.set(0, s * -0.1, s * -0.34);
      rig.ears.push(ear);
    }
  },

  * rabbit(kit) {
    const { add, group, rig, coat, face } = kit;
    const skull = blob(0.64, 0.58, 0.58, { fine: 2, dent: 0.02, shape(p) {
      p.x *= 0.92 + 0.16 * smooth(0.25, -0.25, p.y);
      p.y *= p.y > 0 ? 1 : 0.9;
    } });
    yield;
    add(face, skull, coat.coat);
    add(face, pad(skull, (p, n) => Math.min(n.z * 0.8 - 0.1, 0.1 + 0.16 * smooth(0.3, -0.2, p.y) - Math.abs(p.x), 0.5 - p.y), 0.02), coat.light, { solid: false });
    const part = yield* snout(kit, { size: 0.68, y: -0.15, z: front(skull, 0, -0.15), nose: [0.078, 0.055, 0.05] });
    for (const s of [-1, 1]) {
      yield;
      add(part, blob(0.034, 0.055, 0.02, { fine: 0.5, dent: 0.001 }), "#fffaf0", { at: [s * 0.036, -0.325, 0.735], solid: false, bare: true });
      add(face, blob(0.085, 0.055, 0.02, { fine: 0.6, dent: 0.003 }), coat.inner, { at: [s * 0.41, -0.11, front(skull, s * 0.41, -0.11)], turn: [0.1, s * 0.75, 0], solid: false }); // a warm cheek
      eye(kit, { s, at: [s * 0.27, 0.075, front(skull, s * 0.27, 0.075) - 0.045], turn: 0.46, size: 1.06, lid: coat.coat, brow: { color: coat.light, at: [s * 0.26, 0.265, front(skull, s * 0.26, 0.265) + 0.002] }, dark: "#5a4034" });
      yield;
      // One ear up, one that never stays up
      const ear = group(face, s * 0.25, 0.42, -0.06), flap = leaf(0.165, 0.5, 0.062, { narrow: 0.25, from: 0.5, fold: s > 0 ? 0.12 : null, k: 5.4, up: 0.4 });
      add(ear, flap, coat.patch, { thin: 0.1 });
      add(ear, pad(flap, (p, n) => Math.min(n.z * 0.8 - 0.2, 0.36 - (s > 0 ? Math.hypot(p.x / 0.27, (p.y - 0.2) / 0.74) : Math.hypot(p.x / 0.27, (p.y - 0.34) / 1.02))), 0.012), coat.inner, { solid: false, thin: 0.18 });
      ear.rotation.set(-0.06, s * -0.1, s * -0.2);
      rig.ears.push(ear);
    }
  },

  * parrot(kit) {
    const { add, group, rig, coat, face } = kit;
    const skull = blob(0.56, 0.55, 0.54, { fine: 1.8, dent: 0.018, shape(p) { p.x *= 1 + 0.08 * smooth(0.1, -0.35, p.y); } });
    yield;
    add(face, skull, coat.coat);
    // Light round the eyes, and the rose ring of Bengaluru's own parakeets
    add(face, pad(skull, (p, n) => Math.min(n.z, 0.235 - Math.hypot(Math.abs(p.x) - 0.24, p.y - 0.07) * 1.05), 0.018), coat.light, { solid: false });
    add(face, pad(skull, (p) => Math.min(0.055 - Math.abs(p.y + 0.36 + p.z * 0.1), 0.42 - p.z + 0.2), 0.02), coat.inner, { solid: false });
    yield;
    beak(kit, { size: 0.98, y: -0.06, z: front(skull, 0, -0.06) - 0.03 });
    for (const s of [-1, 1]) {
      yield;
      eye(kit, { s, at: [s * 0.255, 0.085, front(skull, s * 0.255, 0.085) - 0.035], turn: 0.52, size: 1.0, lid: coat.light, brow: { color: coat.patch, at: [s * 0.25, 0.255, front(skull, s * 0.25, 0.255) + 0.004] } });
      const plume = group(face, s * 0.07, 0.46, 0.04);
      add(plume, blob(0.075, s > 0 ? 0.2 : 0.16, 0.05, { dent: 0.006, shape(p) { p.y += 0.12; p.z -= p.y * p.y * 1.1; } }), s > 0 ? coat.wing : coat.patch);
      plume.rotation.z = s * -0.3;
      rig.ears.push(plume);
    }
  },

  * owl(kit) {
    const { add, group, rig, coat, face } = kit;
    const skull = blob(0.76, 0.56, 0.56, { fine: 2, dent: 0.02, shape(p) { p.y += 0.07 * smooth(0.25, 0.7, Math.abs(p.x)) * smooth(0, 0.3, p.y); } });
    yield;
    add(face, skull, coat.coat);
    // Two round plates make the face
    add(face, pad(skull, (p, n) => Math.min(n.z, 0.3 - Math.hypot(Math.abs(p.x) - 0.25, p.y - 0.01)), 0.03), coat.light, { solid: false });
    yield;
    beak(kit, { size: 0.72, y: -0.06, z: front(skull, 0, -0.06) + 0.005 });
    for (const s of [-1, 1]) {
      yield;
      eye(kit, { s, at: [s * 0.265, 0.045, front(skull, s * 0.265, 0.045) - 0.03], turn: 0.36, size: 1.42, lid: coat.lid, brow: { color: coat.patch, at: [s * 0.24, 0.3, front(skull, s * 0.24, 0.3) + 0.01] } });
      yield;
      const tuft = group(face, s * 0.5, 0.36, 0.02);
      add(tuft, leaf(0.17, 0.23, 0.085, { narrow: 0.55, from: 0.1, up: 0.12 }), coat.patch);
      tuft.rotation.z = s * -0.5;
      rig.ears.push(tuft);
    }
  },
};

/* ---------- Poses ---------- */

/** lid: 0 open, 1 shut. ear: up (+) or down (-). The rest are turns in radians. */
const POSE = Object.freeze({
  idle: { lid: 0, ear: 0, pitch: 0, roll: 0.03, jaw: 0, wag: 0.5, lift: 0, up: 0, brow: 0, cheek: 0 },
  listening: { lid: 0.02, ear: 0.3, pitch: -0.05, roll: 0.17, jaw: 0, wag: 0.25, lift: 0.03, up: 0, brow: 0.022, cheek: 0 },
  thinking: { lid: 0.18, ear: 0.08, pitch: -0.1, roll: -0.15, jaw: 0, wag: 0.12, lift: 0.01, up: 0.5, brow: 0.012, cheek: 0 },
  speaking: { lid: 0.12, ear: 0.1, pitch: -0.02, roll: 0.02, jaw: 0.2, wag: 0.6, lift: 0.01, up: 0, brow: 0.01, cheek: 0.1 },
  happy: { lid: 0.12, ear: 0.18, pitch: -0.09, roll: 0.08, jaw: 0.42, wag: 2.4, lift: 0.03, up: 0, brow: 0.018, cheek: 0.85 },
  resting: { lid: 0.88, ear: -0.3, pitch: 0.2, roll: 0.09, jaw: 0, wag: 0, lift: -0.07, up: 0, brow: -0.008, cheek: 0 },
});

/** What an act adds at this moment: all parts, most of them 0. */
const calm = Object.fromEntries(PARTS.map((part) => [part, 0]));
/** A part that swings after a movement and comes to rest, like an ear. */
function swing(state, name, push, dt) {
  const at = state[name] ?? 0, speed = (state[`${name}V`] ?? 0) + (push - at * 190 - (state[`${name}V`] ?? 0) * 11) * dt;
  state[`${name}V`] = speed;
  return (state[name] = Math.max(-0.7, Math.min(0.7, at + speed * dt)));
}

/** Moves a figure toward its pose, with what it acts on top. `state` keeps the values between calls. */
function animate({ root, rig, pet }, state, { pose, t, dt, look, level, still, act }) {
  const want = POSE[pose] ?? POSE.idle, ease = still ? 1 : 1 - Math.exp(-dt * 7), a = { ...calm };
  if (act) ACTS[act.name][1](a, act.k, act.k * ACTS[act.name][0], pet);
  for (const key of Object.keys(want)) state[key] = (state[key] ?? want[key]) + (want[key] - (state[key] ?? want[key])) * ease;
  const slow = still ? 1 : 1 - Math.exp(-dt * 5), quick = still ? 1 : 1 - Math.exp(-dt * 13);
  state.x = (state.x ?? 0) + (look.x - (state.x ?? 0)) * slow;
  state.y = (state.y ?? 0) + (look.y - (state.y ?? 0)) * slow;
  state.ex = (state.ex ?? 0) + (look.x - (state.ex ?? 0)) * quick;
  state.ey = (state.ey ?? 0) + (look.y - (state.ey ?? 0)) * quick;
  state.level = (state.level ?? 0) + ((pose === "speaking" ? level : 0) - (state.level ?? 0)) * (still ? 1 : 1 - Math.exp(-dt * 18));
  const wag = Math.max(0, state.wag + a.wag), go = still ? 0 : 1;
  state.wave = (state.wave ?? 0) + dt * go * wag * 5;

  const asleep = pose === "resting" ? 1 : 0, awake = 1 - asleep, breath = go * Math.sin(t * (asleep ? 1.15 : 1.9)), hop = pose === "happy" && !still ? Math.abs(Math.sin(t * 5.2)) : 0;
  // The whole figure: it shifts its weight, turns a little to where it looks, and an act throws it about
  const lean = go * awake * Math.sin(t * 0.55) * 0.014, down = 1 - a.squash - hop * -0.03, wide = 1 + a.squash * 0.55 - hop * 0.012;
  root.position.set(a.x, a.y + hop * 0.05, a.z);
  root.rotation.set(a.lean, state.x * 0.16 * awake + a.turn, a.tilt + lean);
  root.scale.set(wide, down, wide);
  rig.trunk.scale.set(1 + breath * 0.012, 1 + breath * 0.016, 1 + breath * 0.024);
  rig.head.position.set(rig.rest.head.x, rig.rest.head.y + state.lift + breath * 0.02 + hop * 0.03 + a.dip, rig.rest.head.z + asleep * 0.05 + a.neck);
  const yaw = state.x * 0.5 * awake + a.yaw, pitch = state.pitch - state.y * 0.22 + breath * 0.012 + a.pitch, tip = state.roll + go * Math.sin(t * 0.6) * 0.03 + a.roll;
  rig.head.rotation.set(pitch, yaw, tip);

  // Ears and tail swing after what the head and the body do
  let flopZ = 0, flopX = 0, sway = 0;
  if (go) {
    const v = (name, now) => {
      const speed = (now - (state[`${name}0`] ?? now)) / Math.max(dt, 0.01);
      state[`${name}0`] = now;
      return Math.max(-9, Math.min(9, speed));
    };
    const spin = v("yaw", yaw), roll = v("tip", tip), up = v("up", root.position.y + rig.head.position.y * down), nod = v("nod", pitch), turn = v("turn", a.turn + a.tilt);
    flopZ = swing(state, "flopZ", (spin + roll) * -9, dt);
    flopX = swing(state, "flopX", up * -26 - nod * 9 + (state.gust ?? 0) * 60, dt);
    sway = swing(state, "sway", turn * -8, dt);
    state.gust = (state.gust ?? 0) * Math.exp(-dt * 6);
  }

  // A blink now and then, sometimes two
  let shut = state.lid + a.lid;
  if (!still && !asleep) {
    const beat = t % 4.1, blink = Math.max(1 - Math.abs(beat - 0.11) / 0.1, t % 8.2 > 4.1 ? 1 - Math.abs(beat - 0.36) / 0.1 : 0, 0);
    shut = Math.max(shut, blink);
  }
  rig.lids.forEach((lid, i) => (lid.rotation.x = -1.05 - a.wide * 0.6 + Math.max(0, Math.min(1, shut * (i ? 1 : 1 - a.wink))) * 2.05));
  for (const lower of rig.under) lower.rotation.x = 0.6 - Math.min(2.5, state.cheek + a.cheek) * 0.62; // from below: eyes that laugh
  const ex = Math.max(-1, Math.min(1, state.ex + a.eyeX)), ey = Math.max(-1, Math.min(1, state.ey + a.eyeY));
  rig.eyes.forEach((eye, i) => {
    const inward = (i ? -1 : 1) * a.cross;
    eye.rotation.set(-ey * 0.35 - state.up * 0.7 + a.cross * 0.25, ex * 0.5 + inward * 0.55, 0);
    eye.position.set(ex * 0.014 + inward * 0.014, ey * 0.012 + state.up * 0.016, 0);
    eye.scale.setScalar(1 + a.wide * 0.6);
  });
  rig.brows.forEach((brow, i) => (brow.position.y = rig.rest.brows[i] + state.brow + a.brow + a.wide * 0.05 + (pose === "thinking" && i ? 0.02 : 0)));
  const open = Math.max(0, state.jaw * (pose === "speaking" ? 0.3 : 1) + state.level * 0.4 + a.jaw);
  rig.jaw.rotation.x = open * 0.9;
  rig.jaw.position.y = -0.235 - open * 0.17;
  const flick = go * awake * Math.max(0, 1 - Math.abs((t % 7.3) - 3) / 0.14); // one ear twitches
  rig.ears.forEach((ear, i) => {
    const s = i ? 1 : -1, rest = rig.rest.ears[i], raise = state.ear + a.ear + (i ? flick * 0.3 : 0), up = pet === "rabbit" ? raise * (raise > 0 ? 0.3 : 1.9) : raise; // long ears never cross
    ear.rotation.z = rest.z + s * up * 0.75 - state.x * 0.07 + flopZ + go * Math.sin(t * 1.3 + i) * 0.02 - s * Math.abs(flopX) * 0.25;
    ear.rotation.x = rest.x - up * 0.3 + flopX;
  });
  rig.tail.rotation.set(0, Math.sin(state.wave * 2) * 0.24 * Math.min(1.7, wag) + sway, Math.sin(state.wave * 2) * 0.16 * Math.min(1.7, wag) - asleep * 0.35 - (wag < 0.1 ? 0.12 : 0));
  rig.wings.forEach((wing, i) => {
    const s = i ? 1 : -1, rest = rig.rest.wings[i], lift = i ? a.wingR : a.wingL;
    wing.rotation.z = rest.z + s * (hop * 0.5 + state.cheek * 0.1 + breath * 0.02 + lift);
    wing.rotation.x = rest.x - lift * 0.18;
  });
  rig.legs.forEach((leg, i) => {
    const s = i ? 1 : -1, up = i ? a.pawR : a.pawL;
    leg.rotation.set(-up * 2.05, 0, s * (up * 0.22) + (i ? a.wave * up : 0));
  });
  rig.feet.forEach((foot, i) => (foot.rotation.x = -(i ? a.thump : a.thump * 0.25) * 0.5));
  rig.star.rotation.z = -state.x * 0.1 - flopZ * 0.6 + go * Math.sin(t * 1.9) * 0.03;
  rig.star.rotation.x = Math.max(-0.05, flopX * -0.4);

  // Tears leap from both eyes, stars go round, a butterfly comes by
  const s0 = act ? act.k * ACTS[act.name][0] : 0;
  rig.tears.forEach((tear, i) => {
    const s = i % 2 ? 1 : -1, u = (s0 * 1.15 + (i >> 1) / 6) % 1, size = Math.min(1, a.tears) * Math.min(1, u * 5) * (1 - u ** 5);
    tear.visible = size > 0.03;
    if (!tear.visible) return;
    tear.position.set(s * (0.3 + u * (0.5 + 0.12 * (i % 3))), 0.06 + u * 1.25 - u * u * 2.3, 0.6 + u * 0.3);
    tear.rotation.z = s * -(0.5 + u * 2.2);
    tear.scale.setScalar(size * (1.25 + 0.2 * (i % 3)));
  });
  rig.stars.forEach((one, i) => {
    const w = s0 * 4.2 + (i * Math.PI * 2) / 5;
    one.visible = a.stars > 0.02;
    one.position.set(Math.cos(w) * 0.78, 0.8 + Math.sin(w * 2) * 0.05, Math.sin(w) * 0.6);
    one.rotation.set(0, -w, s0 * 3);
    one.scale.setScalar(Math.max(0.01, a.stars));
  });
  rig.fly.visible = a.fly > 0;
  if (rig.fly.visible) {
    const [x, y, z] = flight(a.fly, s0), [nx, , nz] = flight(Math.min(1, a.fly + 0.01), s0), rests = a.cross > 0.6;
    rig.fly.position.set(x, y, z);
    rig.fly.rotation.set(rests ? -0.5 : 0.25, rests ? 0 : Math.atan2(nx - x, nz - z), 0);
    rig.flaps.forEach((flap, i) => (flap.rotation.z = (i ? 1 : -1) * (rests ? 0.75 + Math.sin(s0 * 5) * 0.35 : 0.3 + Math.sin(s0 * 34) * 0.85)));
  }
  return Math.max(0, root.position.y);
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
    uniforms: { map: { value: target.texture }, taps: { value: taps }, tint: { value: new Color(tint) }, size: { value: new Vector2(FLOOR.w, FLOOR.d) }, area: { value: new Vector2(FLOOR.x, FLOOR.z) }, feet: { value: [new Vector4(), new Vector4()] }, power: { value: 0.5 }, lift: { value: 0 } },
    vertexShader: "varying vec2 at; void main() { vec4 p = modelMatrix * vec4(position, 1.0); at = p.xz; gl_Position = projectionMatrix * viewMatrix * p; }",
    fragmentShader: `uniform sampler2D map; uniform vec2 taps[28]; uniform vec3 tint; uniform vec2 size; uniform vec2 area; uniform vec4 feet[2]; uniform float power; uniform float lift; varying vec2 at;
float spot(vec2 c, vec2 r) { return exp(-dot((at - c) / r, (at - c) / r)); }
float foot(vec4 f) { return spot(f.xy, f.zw) + spot(f.xy * vec2(-1.0, 1.0), f.zw); }
void main() {
  float away = max(0.0, dot(at - vec2(0.1, 0.2), normalize(vec2(0.86, -0.29))));
  float soft = 0.03 + away * 0.085, sum = 0.0;
  float turn = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * 6.2832;
  mat2 spin = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
  for (int i = 0; i < 28; i++) sum += texture2D(map, (at + spin * taps[i] * soft * vec2(1.0, 1.25) - area) / size).r;
  float fall = sum / 28.0 * mix(0.9, 0.0, smoothstep(0.1, 2.5, away));
  float touch = 0.55 * spot(vec2(0.0, 0.1), vec2(0.72, 0.5)) + 0.5 * (foot(feet[0]) + foot(feet[1]));
  touch *= 1.0 - min(0.8, lift * 2.4);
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
export async function createStudio(canvas, { pet = "dog", collar = "green", view = "portrait", dark = false, shadow = true, ratio = 1, room = 1 } = {}) {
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
      tear: new MeshStandardMaterial({ color: "#7cc3dc", roughness: 0.16 }),
      star: new MeshStandardMaterial({ color: "#efb443", roughness: 0.4, emissive: "#7a4d0c", emissiveIntensity: 0.5 }),
      wing: new MeshStandardMaterial({ color: "#d9703f", roughness: 0.7 }),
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
    floor?.look.uniforms.feet.value.forEach((foot, i) => foot.set(...figureNow.feet[i]));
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
      const aspect = width / height, tall = frame.height * room, distance = camera.position.z;
      camera.aspect = aspect;
      // The whole height always fits; a narrow picture steps back until the figure's width fits as well.
      const need = Math.max(tall, ((view === "bust" ? 1.9 : 2.35) * room) / aspect);
      camera.fov = (Math.atan(need / 2 / distance) * 360) / Math.PI;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    },
    draw({ pose = "idle", t = 0, dt = 0.033, look = { x: 0, y: 0 }, level = 0, still = false, act = null } = {}) {
      const lift = animate(figureNow, state, { pose, t, dt, look, level, still, act });
      if (floor) floor.look.uniforms.lift.value = lift;
      scene.updateMatrixWorld();
      floor?.update(renderer, scene, camera);
      renderer.render(scene, camera);
    },
    /** Something rushes past: the ears fly up. */
    gust: (much) => (state.gust = Math.max(-1, Math.min(1, much))),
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
 * drawn (the picture then stays), or { pose(name), act(name), level(0..1), pet(kind, collar), destroy() }.
 * The canvas is larger than `host` on every side (ROOM), so that a jump is not cut off.
 */
const ROOM = 1.24;
export async function mountCompanion(host, { pet = "dog", collar = "green", view = "portrait" } = {}) {
  if (!host) return null;
  const canvas = document.createElement("canvas"), still = stillness();
  canvas.setAttribute("aria-hidden", "true");
  let studio;
  try {
    studio = await createStudio(canvas, { pet, collar, view, room: ROOM, dark: theme() === "dark", ratio: Math.min(devicePixelRatio || 1, 1.5) });
  } catch {
    return null;
  }
  let raf = 0, last = 0, shown = true, held = false, ready = false, over = false, sized = false, pose = "idle", loud = 0, playing = null, seen = 0, glance = 0;
  const look = { x: 0, y: 0 };
  /** Nobody moves the pointer: it looks about by itself, as animals do. */
  function wander(now) {
    if (now - seen < 2600 || now < glance) return;
    glance = now + 700 + Math.random() * 2600;
    Object.assign(look, Math.random() < 0.4 ? { x: 0, y: 0 } : { x: Math.random() * 1.5 - 0.75, y: Math.random() * 0.8 - 0.35 });
  }
  function end(finished) {
    const { done } = playing;
    playing = null;
    done(finished);
  }

  function draw(now) {
    raf = 0;
    if (over || !shown || held || !sized || document.hidden) return;
    if (last && now - last < FRAME_MS - 4 && !still.matches) return wake();
    const dt = last ? Math.min(0.06, (now - last) / 1000) : 0.033;
    last = now;
    wander(now);
    let act = null;
    if (playing) {
      playing.from ??= now;
      const long = ACTS[playing.name][0] * 1000, k = (now - playing.from) / long;
      if (still.matches || (k >= 1 && !(playing.round && LOOPS.includes(playing.name)))) end(!still.matches);
      else act = { name: playing.name, k: k % 1 };
    }
    studio.draw({ pose, act, t: now / 1000, dt, look: still.matches ? { x: 0, y: 0 } : look, level: loud, still: still.matches });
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
    studio.size(w * ROOM, h * ROOM);
    last = 0;
    if (ready && !document.hidden) draw(performance.now()); // at once: a new size clears the picture
  };
  // It looks where the pointer is, from anywhere on the page; on a touch screen it looks ahead.
  const follow = (event) => {
    if (event.pointerType === "touch") return;
    const box = host.getBoundingClientRect(), x = (event.clientX - box.left - box.width / 2) / (innerWidth * 0.5), y = (box.top + box.height * 0.38 - event.clientY) / (innerHeight * 0.6);
    look.x = Math.max(-1, Math.min(1, x));
    look.y = Math.max(-1, Math.min(1, y));
    seen = last;
  };
  const ahead = () => (seen = 0);
  const back = () => {
    last = 0;
    wake();
  };
  const gone = (event) => {
    event.preventDefault();
    over = true;
    if (playing) end(false);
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
      if (playing && !["idle", "happy"].includes(pose)) end(false); // what the assistant does comes first
      back();
    },
    /** Plays a scene and tells afterwards whether it came to its end. A new one takes the place of the old. */
    act(name, { round = false } = {}) {
      if (!ACTS[name] || still.matches || !["idle", "happy"].includes(pose)) return Promise.resolve(false);
      if (playing) end(false);
      return new Promise((done) => {
        playing = { name, round, done };
        wake();
      });
    },
    stop: () => playing && end(false),
    /** Looks somewhere for a moment (-1 to 1 each way). */
    glance(x, y, ms = 1200) {
      Object.assign(look, { x, y });
      [seen, glance] = [0, performance.now() + ms];
    },
    gust: (much) => studio.gust(much),
    level(value) {
      loud = Math.max(0, Math.min(1, value || 0));
    },
    /** Stands still while another 3D picture on the page is the one being looked at. */
    hold(yes) {
      if (held === yes) return;
      held = yes;
      back();
    },
    async pet(kind, color) {
      await studio.setPet(kind, color);
      back();
    },
    destroy() {
      over = true;
      if (playing) end(false);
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
