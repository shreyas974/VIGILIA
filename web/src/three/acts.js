/**
 * What the companions can act out. An act is a short scene: `play(a, k, t, kind)` writes how far each part is moved at
 * the moment k (0 to 1) into `a`; everything not named stays at 0. companion.js adds it to the pose and lets the ears
 * and the tail swing after it. Acts are play: they never stand for what the assistant does (see ui/pet-life.js).
 */

const { sin, cos, abs, max, min, PI } = Math;
const rise = (from, to, k) => {
  const x = max(0, min(1, (k - from) / (to - from)));
  return x * x * (3 - 2 * x);
};
/** Up until `a`, down again from `b`. */
const hold = (k, a = 0.15, b = 0.8) => rise(0, a, k) * (1 - rise(b, 1, k));
const arc = (from, to, k) => (k > from && k < to ? sin(((k - from) / (to - from)) * PI) : 0);
/** Crouch, fly and land between two moments: squashed before and after, stretched in the air. */
function leap(a, k, from, to, high) {
  const span = to - from, air = arc(from, to, k);
  a.y += air * high;
  a.squash += 0.16 * arc(Math.max(0, from - span * 0.7), from + 0.02, k) + 0.2 * arc(to - 0.01, Math.min(1, to + span * 0.55), k) - 0.1 * air;
}
const bird = (kind) => kind === "parrot" || kind === "owl";
const arms = (a, kind, right, left = 0) => {
  if (bird(kind)) [a.wingR, a.wingL] = [right * 1.5, left * 1.5];
  else [a.pawR, a.pawL] = [right, left];
};

export const PARTS = ["x", "y", "z", "turn", "tilt", "lean", "squash", "pitch", "yaw", "roll", "dip", "neck", "lid", "wink", "wide", "jaw", "ear", "brow", "cheek", "wag", "pawR", "pawL", "wave", "thump", "wingR", "wingL", "tears", "stars", "cross", "eyeX", "eyeY", "fly"];

/** name -> [seconds, play]. Those in LOOPS can go round without a jump. */
export const ACTS = Object.freeze({
  laugh: [2.9, (a, k, t, kind) => {
    const e = hold(k, 0.1, 0.84), ha = abs(sin(t * 12.5)), slap = max(0, sin(t * 6.25));
    Object.assign(a, { y: ha * 0.07 * e, squash: (0.09 - ha * 0.13) * e, tilt: sin(t * 3.1) * 0.09 * e, pitch: (-0.24 + ha * 0.1) * e, roll: sin(t * 3.1) * 0.14 * e, jaw: (0.55 + ha * 0.45) * e, cheek: 2.3 * e, brow: 0.045 * e, ear: (0.1 + ha * 0.35) * e, wag: 2.4 * e, tears: rise(0.35, 0.6, k) * e * 0.55 });
    arms(a, kind, slap * 0.45 * e, bird(kind) ? slap * 0.45 * e : 0);
  }],
  giggle: [1.7, (a, k, t, kind) => {
    const e = hold(k, 0.08, 0.75);
    Object.assign(a, { turn: sin(t * 17) * 0.13 * e, tilt: sin(t * 8.5) * 0.1 * e, squash: 0.08 * e, y: abs(sin(t * 17)) * 0.03 * e, pitch: 0.12 * e, roll: sin(t * 8.5 + 1) * 0.18 * e, jaw: 0.6 * e, cheek: 2.3 * e, brow: 0.03 * e, ear: -0.15 * e, thump: max(0, sin(t * 19)) * e, wag: 2 * e });
    arms(a, kind, 0.3 * e, 0.3 * e);
  }],
  cry: [3.6, (a, k, t, kind) => {
    const e = hold(k, 0.14, 0.86), sob = max(0, sin(t * 9.4)), wail = rise(0.2, 0.4, k) * (1 - rise(0.62, 0.74, k));
    Object.assign(a, { y: sob * 0.018 * e, squash: (0.05 - sob * 0.05) * e, pitch: (0.16 - 0.48 * wail) * e + sob * 0.03 * e, roll: sin(t * 1.9) * 0.1 * e, jaw: (0.25 + 0.6 * wail + sob * 0.1) * e, lid: (0.42 + 0.2 * wail) * e, cheek: 0.7 * e, brow: 0.038 * e, ear: (-0.75 + sob * 0.1) * e, dip: -0.03 * e, tears: rise(0.12, 0.25, k) * (1 - rise(0.84, 0.95, k)), wag: -0.45 * e });
    const wipe = rise(0.68, 0.76, k) * (1 - rise(0.9, 0.98, k));
    arms(a, kind, wipe * 0.95, 0);
    a.wave += sin(t * 9) * 0.3 * wipe;
  }],
  sad: [3, (a, k, t) => {
    const e = hold(k, 0.25, 0.8), sigh = arc(0.42, 0.72, k);
    Object.assign(a, { pitch: 0.2 * e - 0.08 * sigh, roll: 0.2 * e, dip: (-0.05 + 0.04 * sigh) * e, squash: 0.05 * e - 0.06 * sigh, lid: 0.36 * e, brow: 0.036 * e, ear: -0.7 * e, eyeY: 0.5 * e, eyeX: sin(t * 1.4) * 0.3 * e, wag: -0.45 * e, jaw: 0.14 * sigh });
  }],
  sneeze: [2.5, (a, k, t) => {
    const load = rise(0.04, 0.5, k) * (1 - rise(0.56, 0.6, k)), blow = arc(0.56, 0.74, k), after = rise(0.72, 0.8, k) * (1 - rise(0.92, 1, k)), jerk = sin(k * 34) * 0.05 * load;
    Object.assign(a, { pitch: -0.42 * load + jerk + 0.62 * blow, jaw: 0.55 * load + 0.7 * blow, lid: 0.75 * load + blow, brow: 0.04 * load, z: -0.18 * blow, y: 0.16 * blow, squash: -0.09 * load + 0.16 * blow, ear: 0.35 * load - 1.1 * blow + 0.3 * after, wide: 0.22 * after, yaw: sin(t * 24) * 0.16 * after * (1 - rise(0.8, 0.95, k)), wingR: 1.2 * blow, wingL: 1.2 * blow, cross: after * 0.5 });
  }],
  yawn: [2.8, (a, k) => {
    const e = hold(k, 0.35, 0.66), smack = arc(0.78, 0.98, k);
    Object.assign(a, { pitch: -0.34 * e, roll: 0.14 * e, jaw: 1.15 * e + 0.2 * smack * abs(sin(k * 60)), lid: e, ear: -0.5 * e, squash: -0.09 * e + 0.05 * smack, cheek: 0.5 * e, wingR: 0.8 * e, wingL: 0.8 * e, lean: -0.05 * e });
  }],
  shake: [1.7, (a, k, t) => {
    const e = hold(k, 0.2, 0.62), z = sin(t * 27);
    Object.assign(a, { yaw: z * 0.36 * e, roll: sin(t * 27 + 0.9) * 0.24 * e, turn: sin(t * 27 - 0.8) * 0.12 * e, lid: 0.9 * e, ear: z * 0.5 * e, squash: 0.06 * e, dip: -0.03 * e, wag: 1.5 * e });
  }],
  jump: [1.5, (a, k, t, kind) => {
    leap(a, k, 0.22, 0.62, 0.44);
    const air = arc(0.18, 0.66, k), e = hold(k, 0.2, 0.75);
    Object.assign(a, { pitch: -0.16 * air, jaw: 0.6 * e, cheek: 0.9 * e, ear: -0.4 * air, wag: 2.4 * e });
    arms(a, kind, 0.6 * air, 0.6 * air);
  }],
  spin: [2.1, (a, k, t) => {
    const go = rise(0.12, 0.86, k);
    Object.assign(a, { turn: go * PI * 4, y: abs(sin(go * PI * 5)) * 0.09, yaw: 0.55 * arc(0.05, 0.9, k), tilt: 0.08 * arc(0.1, 0.9, k), jaw: 0.5 * arc(0, 1, k), wag: 2.6 * arc(0, 1, k), squash: 0.12 * arc(0, 0.16, k) + 0.12 * arc(0.86, 1, k), ear: -0.3 * arc(0.1, 0.9, k), eyeX: arc(0.05, 0.9, k) });
  }],
  dizzy: [3, (a, k, t) => {
    const e = hold(k, 0.1, 0.72), up = rise(0.8, 0.86, k) * (1 - rise(0.94, 1, k));
    Object.assign(a, { stars: hold(k, 0.08, 0.76), roll: sin(t * 4.6) * 0.24 * e, pitch: cos(t * 4.6) * 0.14 * e, tilt: sin(t * 4.6 - 1) * 0.09 * e, eyeX: cos(t * 9) * e, eyeY: sin(t * 9) * e, cross: 0.5 * e, lid: 0.28 * e, jaw: 0.28 * e, ear: -0.35 * e, yaw: sin(t * 26) * 0.2 * up, wide: 0.15 * up });
  }],
  wave: [2.4, (a, k, t, kind) => {
    const e = hold(k, 0.2, 0.78);
    Object.assign(a, { roll: -0.16 * e, tilt: 0.05 * e, jaw: 0.45 * e, cheek: 0.8 * e, ear: 0.25 * e, brow: 0.02 * e, wag: 2 * e, wave: (0.72 + sin(t * 11) * 0.34) * e, squash: -0.03 * e });
    arms(a, kind, e * (bird(kind) ? 1 + sin(t * 11) * 0.3 : 1.06));
  }],
  point: [2.6, (a, k, t, kind) => {
    const e = hold(k, 0.16, 0.88), nod = sin(t * 7) * 0.05 * e;
    Object.assign(a, { yaw: 0.3 * e, eyeX: 0.7 * e, roll: -0.1 * e, pitch: nod, jaw: 0.35 * e, cheek: 0.5 * e, ear: 0.3 * e, brow: 0.02 * e, wag: 1.6 * e, wave: 0.95 * e });
    arms(a, kind, e * (0.82 + nod));
  }],
  tilt: [2.4, (a, k) => {
    const first = hold(k, 0.14, 0.42), second = rise(0.46, 0.56, k) * (1 - rise(0.86, 1, k));
    Object.assign(a, { roll: 0.44 * first - 0.44 * second, ear: 0.45 * (first + second), brow: 0.03 * (first + second), wide: 0.1 * (first + second), neck: 0.06 * (first + second) });
  }],
  startled: [1.3, (a, k, t, kind) => {
    leap(a, k, 0.06, 0.42, 0.24);
    const e = rise(0, 0.07, k) * (1 - rise(0.6, 1, k));
    Object.assign(a, { wide: 0.32 * e, ear: 0.95 * e, brow: 0.05 * e, jaw: 0.4 * e, lean: -0.1 * e, pitch: -0.1 * e, wag: 0.5 * e });
    arms(a, kind, 0.4 * e, 0.4 * e);
  }],
  peek: [3.2, (a, k, t) => {
    const e = hold(k, 0.24, 0.8);
    Object.assign(a, { z: 1.25 * e, lean: 0.12 * e, pitch: -0.02 * e, yaw: sin(k * PI * 3) * 0.28 * e, roll: sin(k * PI * 3) * 0.2 * e, wide: 0.16 * e, ear: 0.35 * e, brow: 0.02 * e, y: -0.06 * e });
  }],
  dance: [3.2, (a, k, t, kind) => {
    const e = hold(k, 0.08, 0.9), w = t * PI * 3.75, side = sin(w / 2), beat = abs(sin(w / 2));
    Object.assign(a, { y: beat * 0.12 * e, squash: (0.12 - beat * 0.17) * e, tilt: side * 0.13 * e, turn: side * 0.24 * e, roll: -side * 0.2 * e, pitch: -0.06 * e, jaw: 0.5 * e, cheek: 1.6 * e, ear: (0.4 - beat * 0.6) * e, wag: 2.4 * e });
    arms(a, kind, max(0, side) * 0.8 * e, max(0, -side) * 0.8 * e);
  }],
  faint: [4.4, (a, k, t, kind) => {
    const sway = rise(0, 0.14, k) * (1 - rise(0.2, 0.26, k)), down = rise(0.2, 0.33, k) * (1 - rise(0.84, 0.94, k)), over = down * 1.42 + arc(0.33, 0.4, k) * -0.09;
    const peep = rise(0.58, 0.61, k) * (1 - rise(0.72, 0.74, k));
    Object.assign(a, { tilt: sin(k * 60) * 0.06 * sway - over, x: -1.15 * sin(over), y: 0.62 * sin(over), roll: sin(k * 60) * 0.16 * sway + 0.18 * down, lid: 0.9 * down + 0.3 * sway, wink: peep, jaw: 0.35 * down, ear: -0.4 * down, wag: -0.4 * down + 1.8 * rise(0.9, 1, k) * (1 - rise(0.97, 1, k)), brow: 0.03 * peep, thump: down * abs(sin(t * 4)) * 0.12 });
    arms(a, kind, max(0.5 * down, 1.1 * sway), 0.3 * down);
  }],
  groom: [3.4, (a, k, t, kind) => {
    const e = hold(k, 0.18, 0.84), lick = max(0, sin(t * 8.5));
    Object.assign(a, { pitch: (0.16 - lick * 0.12) * e, roll: 0.2 * e, yaw: -0.24 * e, lid: 0.72 * e, jaw: lick * 0.26 * e, cheek: 0.5 * e, ear: 0.1 * e, wave: lick * 0.16 * e });
    arms(a, kind, 0.86 * e);
  }],
  bat: [1.6, (a, k, t, kind) => {
    const e = hold(k, 0.14, 0.75), jab = max(0, sin(t * 15));
    Object.assign(a, { wide: 0.24 * e, ear: 0.3 * e, neck: 0.08 * e, wag: 1.2 * e, wave: jab * 0.7 * e, squash: 0.05 * e });
    arms(a, kind, (0.55 + jab * 0.4) * e);
  }],
  thump: [2, (a, k, t) => {
    const e = hold(k, 0.12, 0.8);
    Object.assign(a, { thump: max(0, sin(t * 16)) * e, ear: 0.5 * e, brow: 0.018 * e, y: max(0, sin(t * 16 + 2)) * 0.012 * e, wide: 0.1 * e, pitch: sin(t * 22) * 0.015 * e });
  }],
  round: [3.8, (a, k) => { // an owl looks behind itself, all the way
    const go = rise(0.1, 0.4, k) * PI + rise(0.56, 0.86, k) * PI;
    Object.assign(a, { yaw: go, wide: 0.12 * (1 - rise(0.86, 0.98, k)) * rise(0.02, 0.1, k), ear: 0.2 * arc(0, 1, k), lid: arc(0.88, 0.96, k) });
  }],
  bob: [2.6, (a, k, t) => {
    const e = hold(k, 0.1, 0.85), b = sin(t * 11);
    Object.assign(a, { dip: b * 0.07 * e, pitch: b * 0.2 * e, neck: b * 0.05 * e, jaw: max(0, b) * 0.45 * e, ear: 0.6 * e, wingR: (0.5 + b * 0.3) * e, wingL: (0.5 + b * 0.3) * e, squash: b * 0.03 * e, roll: sin(t * 5.5) * 0.12 * e });
  }],
  flap: [2.2, (a, k, t) => {
    const e = hold(k, 0.22, 0.76), beat = (0.5 + 0.5 * sin(t * 26)) * 1.9;
    leap(a, k, 0.24, 0.78, 0.3);
    Object.assign(a, { wingR: beat * e, wingL: beat * e, wide: 0.12 * e, jaw: 0.35 * e, ear: 0.4 * e, tilt: sin(t * 5) * 0.05 * e });
  }],
  look: [3, (a, k) => {
    const left = hold(k, 0.14, 0.4), right = rise(0.46, 0.58, k) * (1 - rise(0.86, 1, k));
    Object.assign(a, { yaw: 0.55 * left - 0.5 * right, eyeX: left - right, ear: 0.25 * (left + right), turn: 0.1 * left - 0.1 * right, brow: 0.012 * (left + right), neck: 0.05 * (left + right) });
  }],
  butterfly: [6, (a, k, t) => { // it sits down on the nose
    const sits = rise(0.44, 0.48, k) * (1 - rise(0.74, 0.77, k)), load = rise(0.6, 0.74, k) * (1 - rise(0.76, 0.78, k)), blow = arc(0.76, 0.84, k), away = rise(0.79, 0.86, k) * (1 - rise(0.94, 1, k)), before = rise(0.02, 0.1, k) * (1 - rise(0.42, 0.48, k)), p = flight(k, t);
    Object.assign(a, { fly: k, yaw: max(-0.5, min(0.5, p[0] * 0.4)) * (before + away), pitch: -p[1] * 0.12 * (before + away) - 0.3 * load + 0.5 * blow, eyeX: max(-1, min(1, p[0])) * (before + away), eyeY: max(-1, min(1, p[1])) * (before + away), cross: 1.2 * sits, wide: 0.16 * (before + sits) + 0.2 * away, jaw: 0.4 * load + 0.7 * blow + 0.25 * away, lid: 0.7 * load + blow, ear: 0.35 * (before + sits) - 0.9 * blow, brow: 0.025 * (before + sits), z: -0.12 * blow, y: 0.1 * blow, squash: 0.12 * blow });
  }],
  hop: [0.62, (a, k, t, kind) => {
    leap(a, k, 0.2, 0.82, 0.2);
    Object.assign(a, { turn: 0.5, jaw: 0.3, cheek: 0.6, ear: -0.35 * cos(k * PI * 2), wag: 1.6, tilt: -0.06 * sin(k * PI * 2) });
    arms(a, kind, 0.35 * arc(0.1, 0.9, k), 0.35 * arc(0.1, 0.9, k));
  }],
  breathe: [3.4, (a, k) => { // a calm moment, for the pictures that move (ui/flipbook.js)
    Object.assign(a, { squash: -0.022 * sin(k * PI), roll: 0.1 * rise(0.35, 0.6, k), yaw: 0.2 * rise(0.35, 0.6, k), eyeX: 0.7 * rise(0.3, 0.42, k), lid: arc(0.2, 0.32, k) + arc(0.82, 0.94, k), ear: 0.25 * arc(0.6, 0.76, k), wag: 1 });
  }],
});

/** Where the butterfly is, seen from the face, at the moment k. */
export function flight(k, t) {
  const NOSE = [0, 0.1, 0.9], flutter = sin(t * 9) * 0.05, w = k * 15;
  const wild = [sin(w) * 1.05 + 0.4 * (1 - k), 0.5 + cos(w * 0.7) * 0.32, 0.85 + cos(w) * 0.25];
  const near = rise(0.3, 0.45, k) * (1 - rise(0.77, 0.84, k)), off = rise(0.82, 1, k), come = 1 - rise(0, 0.12, k);
  return NOSE.map((n, i) => n * near + wild[i] * (1 - near) + [1.6, 1.3, 0.2][i] * (off + come) + (i === 1 ? flutter * (1 - near) : 0));
}
export const LOOPS = Object.freeze(["hop"]);
