/**
 * A small Bengaluru street in clay, for the practice walk on the front page: a figure walks from the first house past
 * the tea stall and the pharmacy to the last one. An illustration, not a map and no sign of where anything is safe.
 *
 * `createStreet(host)` resolves with { step("depart" | "check" | "arrive") }, or null without WebGL (the picture
 * stays). Everything that stands still is one mesh. Shade, puddles of lamp light and the road are painted once on
 * canvases, so weak graphics keep up. At most 30 pictures a second, only on screen.
 */

import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, CylinderGeometry,
  DirectionalLight, DoubleSide, Float32BufferAttribute, Group, HemisphereLight, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, NeutralToneMapping, OrthographicCamera, PlaneGeometry, PMREMGenerator, Points,
  PointsMaterial, Scene, Sprite, SpriteMaterial, SRGBColorSpace, Vector3, WebGLRenderer,
} from "/vendor/three/three.js";
import { blob, clayHeights, clayMaterial, duskSky, gather, hash, knead, noise, resetSeeds, roll, slab, smooth } from "./clay.js";
import { stillness } from "../ui/graphics.js";

const FRAME_MS = 1000 / 30;
const STOPS = Object.freeze({ depart: 0.13, check: 0.53, arrive: 0.9 });
const W = 12.4, D = 7.1, MID = -0.2; // the board, and where its middle lies
const FONT = '"Vigilia", "Vigilia Kannada", "Noto Sans Kannada", "Nirmala UI", sans-serif';

const rest = () => new Promise((go) => setTimeout(go)); // lets a press come through between two steps

function paint(width, height, draw) {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  draw(canvas.getContext("2d"), width, height);
  return Object.assign(new CanvasTexture(canvas), { colorSpace: SRGBColorSpace, anisotropy: 4 });
}
const round = (inner, outer) => paint(64, 64, (g) => {
  const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, inner);
  fade.addColorStop(1, outer);
  g.fillStyle = fade;
  g.fillRect(0, 0, 64, 64);
});

/** The road as it runs through the board, and lines beside it. */
const ROAD = [[-6.4, 1.32], [-3.6, 1.42], [-1, 0.9], [1.6, 0.62], [3.9, 0.78], [6.4, 0.62]];
const middle = new CatmullRomCurve3(ROAD.map(([x, z]) => new Vector3(x, 0, z)));
function beside(offset, y = 0) {
  return (t) => {
    const p = middle.getPointAt(Math.min(1, Math.max(0, t))), d = middle.getTangentAt(Math.min(1, Math.max(0, t)));
    return new Vector3(p.x + d.z * offset, y, p.z - d.x * offset);
  };
}
const PAVEMENT = 0.96; // from the middle of the road to the middle of the pavement
function strip(offset, half, y, parts = 90) {
  const position = [], uv = [], index = [], left = beside(offset + half, y), right = beside(offset - half, y);
  for (let i = 0; i <= parts; i++) {
    const t = i / parts;
    for (const [side, p] of [[1, left(t)], [0, right(t)]]) {
      position.push(Math.max(-W / 2 + 0.03, Math.min(W / 2 - 0.03, p.x)), p.y, p.z);
      uv.push(t, side);
    }
    if (i) index.push(i * 2 - 2, i * 2, i * 2 - 1, i * 2 - 1, i * 2, i * 2 + 1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** Asphalt with wheel tracks, old tar repairs, dust and dry leaves along the edge, and a height picture to match. */
function paintRoad() {
  const w = 1536, h = 160, bumps = Object.assign(document.createElement("canvas"), { width: w, height: h }), b = bumps.getContext("2d");
  b.fillStyle = "#808080";
  b.fillRect(0, 0, w, h);
  const color = paint(w, h, (g) => {
    g.fillStyle = "#6d6a66";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) { // uneven colour
      const x = hash(i, 1, 1) * w, y = hash(i, 2, 1) * h, r = 14 + hash(i, 3, 1) * 46, dark = hash(i, 4, 1) > 0.5;
      const spot = g.createRadialGradient(x, y, 0, x, y, r);
      spot.addColorStop(0, dark ? "rgba(48, 44, 44, 0.16)" : "rgba(160, 146, 126, 0.12)");
      spot.addColorStop(1, "rgba(100, 96, 92, 0)");
      g.fillStyle = spot;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (const [ink, tone, y, thick] of [[g, "rgba(44, 41, 41, 0.26)", 0.3, 19], [g, "rgba(44, 41, 41, 0.26)", 0.7, 19], [b, "rgba(60, 60, 60, 0.7)", 0.3, 16], [b, "rgba(60, 60, 60, 0.7)", 0.7, 16]]) {
      ink.strokeStyle = tone;
      ink.lineWidth = thick;
      ink.beginPath();
      for (let x = 0; x <= w; x += 24) ink.lineTo(x, y * h + noise(x / 210, y * 9, 2) * 6);
      ink.stroke();
    }
    for (const [x, y, rx, ry] of [[250, 98, 52, 20], [700, 46, 66, 17], [1090, 112, 44, 19], [1330, 62, 34, 15]]) { // tar repairs
      for (const [ink, tone] of [[g, "#4a4746"], [b, "#a8a8a8"]]) {
        ink.fillStyle = tone;
        ink.beginPath();
        for (let a = 0; a < 26; a++) {
          const turn = (a / 26) * Math.PI * 2, k = 1 + noise(Math.cos(turn) * 2 + x, Math.sin(turn) * 2, 4) * 0.22;
          ink.lineTo(x + Math.cos(turn) * rx * k, y + Math.sin(turn) * ry * k);
        }
        ink.fill();
      }
    }
    g.fillStyle = "rgba(240, 226, 196, 0.62)";
    for (let x = 20; x < w; x += 96) g.fillRect(x, h / 2 - 2.5, 46, 5);
    for (const side of [0, h]) { // dust and leaves gather at the edge
      const dust = g.createLinearGradient(0, side, 0, side ? h - 40 : 40);
      dust.addColorStop(0, "rgba(196, 158, 110, 0.75)");
      dust.addColorStop(1, "rgba(196, 158, 110, 0)");
      g.fillStyle = dust;
      g.fillRect(0, 0, w, h);
    }
    for (let i = 0; i < 90; i++) {
      const x = hash(i, 8, 2) * w, y = i % 2 ? hash(i, 9, 2) * 16 + 2 : h - hash(i, 9, 2) * 16 - 2;
      g.save();
      g.translate(x, y);
      g.rotate(hash(i, 7, 2) * 6);
      g.fillStyle = ["#a4672f", "#c08b3e", "#7d5a34", "#8f7cc0"][i % 4];
      g.beginPath();
      g.ellipse(0, 0, 5, 2.4, 0, 0, 7);
      g.fill();
      g.restore();
    }
  });
  return { color, bumps: Object.assign(new CanvasTexture(bumps), { anisotropy: 4 }) };
}
/** Paving stones, each a little different, with their joints. */
function paintPavement() {
  const w = 1536, h = 72, stones = 58, bumps = Object.assign(document.createElement("canvas"), { width: w, height: h }), b = bumps.getContext("2d");
  b.fillStyle = "#4a4a4a";
  b.fillRect(0, 0, w, h);
  const color = paint(w, h, (g) => {
    g.fillStyle = "#8d7a66";
    g.fillRect(0, 0, w, h);
    for (let row = 0; row < 2; row++) for (let i = -1; i < stones; i++) {
      const wide = w / stones, x = (i + (row ? 0.5 : 0)) * wide, y = (row * h) / 2, tone = 0.88 + hash(i, row, 6) * 0.2;
      g.fillStyle = `rgb(${212 * tone | 0}, ${194 * tone | 0}, ${168 * tone | 0})`;
      g.fillRect(x + 1.5, y + 1.5, wide - 3, h / 2 - 3);
      b.fillStyle = "#b4b4b4";
      b.fillRect(x + 1.5, y + 1.5, wide - 3, h / 2 - 3);
    }
  });
  return { color, bumps: Object.assign(new CanvasTexture(bumps), { anisotropy: 4 }) };
}
/** A shop sign in both languages. */
const sign = (kannada, english, ground, ink, w = 480, h = 160) => paint(w, h, (g) => {
  g.fillStyle = ground;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = ink;
  g.globalAlpha = 0.5;
  g.lineWidth = 4;
  g.strokeRect(8, 8, w - 16, h - 16);
  g.globalAlpha = 1;
  g.fillStyle = ink;
  g.lineWidth = 4.5;
  g.lineJoin = "round";
  g.textAlign = "center";
  g.textBaseline = "middle";
  const fit = (text, x, room, size, weight) => {
    do g.font = `${weight} ${size}px ${FONT}`; while (g.measureText(text).width > room && (size -= 2) > 16);
    g.fillText(text, x, h / 2 + 3);
    if (weight === 400) g.strokeText(text, x, h / 2 + 3); // the Kannada letters come in one weight: a line makes them bold
  };
  fit(kannada, w * 0.28, w * 0.42, 92, 400);
  fit(english, w * 0.72, w * 0.44, 72, 800);
});

/** What stands on the board: puts still parts into `still`, and gives { solids, lamps, glass } for the shade and lights. */
function* build(still, world, { panes, glow, dark }) {
  const solids = [], lamps = [], { put } = still;
  const stands = (x, z, w, d, h, tree = false) => solids.push({ x, z, w, d, h, tree });
  const pane = (x, y, z, w, h, turn = 0, lit = true) => {
    const mesh = new Mesh(new PlaneGeometry(w, h), lit ? glow : panes);
    mesh.position.set(x, y, z);
    mesh.rotation.y = turn;
    world.add(mesh);
  };

  // The board: earth below, grass on top
  put(slab(W + 0.3, 0.42, D + 0.3, 0.2, { dent: 0.03 }), "#8a5f43", { at: [0, -0.42, MID], low: 0.35 });
  put(slab(W, 0.3, D, 0.14, { dent: 0.02 }), "#7f9560", { at: [0, -0.155, MID], low: 0.1, shift: 0.14 });
  put(slab(W * 0.96, 0.05, 3.1, 0.025, { dent: 0.012 }), "#cdb28c", { at: [0, 0.0, -1.55], low: 0, shift: 0.07 }); // swept earth in front of the houses
  yield;

  // Houses: flat roofs with a low wall, a water tank, a step and a lit door
  const house = (x, z, w, d, h, wall, edge, { tank = true, door = true } = {}) => {
    stands(x, z, w, d, h);
    put(slab(w + 0.16, 0.12, d + 0.16, 0.05), "#b99673", { at: [x, 0.06, z] });
    put(slab(w, h, d, 0.07, { dent: 0.014 }), wall, { at: [x, h / 2 + 0.08, z], low: 0.3 });
    for (const [bx, bz, bw, bd] of [[0, d / 2, w + 0.1, 0.12], [0, -d / 2, w + 0.1, 0.12], [w / 2, 0, 0.12, d], [-w / 2, 0, 0.12, d]]) put(slab(bw, 0.2, bd, 0.05), edge, { at: [x + bx, h + 0.15, z + bz], low: 0.1 });
    if (tank) {
      put(knead(new CylinderGeometry(0.2, 0.21, 0.34, 22, 3), { dent: 0.006 }), "#3d3f42", { at: [x - w * 0.22, h + 0.32, z - d * 0.12] });
      put(blob(0.2, 0.07, 0.2, { fine: 0.5 }), "#45474a", { at: [x - w * 0.22, h + 0.5, z - d * 0.12], low: 0 });
    }
    if (door) {
      const at = x + w * 0.22, front = z + d / 2;
      put(slab(0.46, 0.84, 0.07, 0.03), "#6e4530", { at: [at, 0.5, front + 0.02] });
      pane(at, 0.48, front + 0.062, 0.32, 0.68);
      put(slab(0.62, 0.09, 0.3, 0.035), "#d9c3a0", { at: [at, 0.05, front + 0.2] });
      put(slab(0.74, 0.06, 0.34, 0.03), edge, { at: [at, 1.05, front + 0.14], turn: [0.16, 0, 0], low: 0 });
      put(slab(0.5, 0.42, 0.05, 0.025), "#6e4530", { at: [x - w * 0.24, 0.78, front + 0.02] });
      pane(x - w * 0.24, 0.78, front + 0.05, 0.4, 0.32);
      for (const bar of [-0.1, 0, 0.1]) put(slab(0.018, 0.33, 0.018, 0.008), "#6e4530", { at: [x - w * 0.24 + bar, 0.78, front + 0.065], low: 0 });
    }
    for (const at of [-0.2, 0.22]) { // the side the camera sees
      put(slab(0.05, 0.42, 0.42, 0.025), "#6e4530", { at: [x + w / 2 + 0.012, h * 0.62, z + at * d] });
      pane(x + w / 2 + 0.042, h * 0.62, z + at * d, 0.32, 0.32, Math.PI / 2, at > 0);
    }
  };
  house(-4.55, -1.95, 1.95, 1.5, 1.42, "#c97f5d", "#a4593e");
  yield;
  house(1.05, -2.15, 2.0, 1.5, 1.75, "#e2c08d", "#b98a52", { door: false });
  yield;
  house(4.55, -2.0, 1.85, 1.5, 1.36, "#8fae95", "#5f8268");
  yield;
  house(-2.35, -2.75, 1.5, 1.1, 1.85, "#d7a786", "#a9755a", { tank: false });
  yield;

  // An awning: a cloth over two poles; the low sun comes through it
  const awning = (x, y, z, w, d, one, two) => {
    const stripes = Math.round(w / 0.19);
    for (let i = 0; i < stripes; i++) {
      const cloth = slab(w / stripes, 0.035, d, 0.016, { dent: 0, shape(p) { p.y -= ((p.z / d + 0.5) ** 2) * 0.16; } });
      put(cloth, i % 2 ? one : two, { at: [x - w / 2 + ((i + 0.5) * w) / stripes, y, z], turn: [0.24, 0, 0], low: 0, thin: 0.1 });
    }
  };
  const board = (texture, x, y, z, w, h) => {
    put(slab(w + 0.1, h + 0.1, 0.07, 0.03), "#5b3c2b", { at: [x, y, z] });
    const face = new Mesh(new PlaneGeometry(w, h), new MeshStandardMaterial({ map: texture, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: dark ? 0.5 : 0.28, roughness: 0.6 }));
    face.position.set(x, y, z + 0.052);
    world.add(face);
  };

  // Tea stall: a counter, a kettle, glasses and a bench
  const tx = -1.85, tz = -1.02;
  stands(tx, tz, 1.25, 0.6, 0.6);
  put(slab(1.25, 0.55, 0.5, 0.05), "#3f7d72", { at: [tx, 0.28, tz] });
  put(slab(1.34, 0.06, 0.58, 0.028), "#c89a62", { at: [tx, 0.58, tz], low: 0 });
  for (const s of [-1, 1]) put(roll([[tx + s * 0.6, 0, tz + 0.34], [tx + s * 0.6, 1.24, tz + 0.34]], () => 0.026, { steps: 8, around: 8, dent: 0.002 }), "#7a5138");
  put(slab(1.25, 1.2, 0.05, 0.02), "#7a5138", { at: [tx, 0.64, tz - 0.3] });
  awning(tx, 1.36, tz + 0.08, 1.45, 0.92, "#f3e4c8", "#d8693f");
  board(sign("ಚಹಾ", "TEA", "#a63f24", "#fff1d6"), tx, 1.72, tz + 0.04, 1.14, 0.38);
  put(blob(0.12, 0.1, 0.12, { fine: 0.5 }), "#b9bcbc", { at: [tx - 0.34, 0.71, tz] });
  put(blob(0.05, 0.03, 0.05, { fine: 0.4 }), "#8d9191", { at: [tx - 0.34, 0.82, tz], low: 0 });
  put(roll([[tx - 0.24, 0.7, tz], [tx - 0.17, 0.75, tz], [tx - 0.14, 0.82, tz]], (t) => 0.022 - 0.008 * t, { steps: 8, around: 8, dent: 0 }), "#b9bcbc");
  for (let i = 0; i < 4; i++) put(knead(new CylinderGeometry(0.036, 0.028, 0.09, 12), { dent: 0 }), i % 2 ? "#b8743c" : "#d9b384", { at: [tx + 0.05 + i * 0.13, 0.655, tz + (i % 2) * 0.09], low: 0 });
  yield;
  put(slab(0.86, 0.05, 0.22, 0.022), "#a87345", { at: [tx - 0.05, 0.27, tz + 0.68], low: 0 });
  for (const s of [-1, 1]) put(slab(0.06, 0.26, 0.18, 0.02), "#7a5138", { at: [tx - 0.05 + s * 0.34, 0.13, tz + 0.68] });
  stands(tx, tz + 0.68, 0.8, 0.22, 0.2);

  // Pharmacy, in the front of the second house
  const px = 1.05, pz = -1.4;
  pane(px, 0.55, pz + 0.045, 1.5, 0.78);
  for (const at of [-0.79, -0.27, 0.27, 0.79]) put(slab(0.06, 0.9, 0.07, 0.025), "#4f6f5c", { at: [px + at, 0.5, pz + 0.05] });
  put(slab(1.66, 0.34, 0.16, 0.04), "#d9ccb0", { at: [px, 0.2, pz + 0.12] });
  for (let i = 0; i < 9; i++) put(slab(0.1, 0.1 + hash(i, 1, 9) * 0.07, 0.06, 0.015, { dent: 0 }), ["#e9e2d2", "#5d9a83", "#d98b5f", "#e5c069"][i % 4], { at: [px - 0.62 + i * 0.155, 0.43, pz + 0.13], low: 0 });
  awning(px, 1.12, pz + 0.38, 1.8, 0.66, "#f4ead6", "#4f8a6b");
  board(sign("ಔಷಧಿ", "PHARMACY", "#f4ead6", "#1f6a4c", 640, 148), px, 1.56, pz + 0.07, 1.66, 0.38);
  for (const [w, h] of [[0.24, 0.08], [0.08, 0.24]]) put(slab(w, h, 0.05, 0.02, { dent: 0 }), "#2f8a5f", { at: [px + 1.13, 1.42, pz + 0.12], low: 0 });
  yield;

  // Bus stop, on the near side of the road
  const bx = 2.75, bz = 2.2;
  stands(bx, bz, 1.4, 0.5, 0.5);
  put(slab(1.5, 0.05, 0.66, 0.02), "#cbb594", { at: [bx, 0.025, bz] });
  for (const s of [-1, 1]) put(roll([[bx + s * 0.62, 0.05, bz + 0.2], [bx + s * 0.62, 0.92, bz + 0.2]], () => 0.032, { steps: 8, around: 10, dent: 0.002 }), "#3f5f58");
  put(slab(1.56, 0.07, 0.74, 0.033), "#3b6590", { at: [bx, 0.97, bz + 0.02], turn: [-0.1, 0, 0], low: 0 });
  put(slab(1.0, 0.05, 0.22, 0.022), "#a87345", { at: [bx, 0.34, bz + 0.1], low: 0 });
  for (const s of [-1, 1]) put(slab(0.05, 0.28, 0.16, 0.02), "#3f5f58", { at: [bx + s * 0.38, 0.19, bz + 0.1] });
  put(roll([[bx - 1.02, 0, bz + 0.05], [bx - 1.02, 1.2, bz + 0.05]], () => 0.026, { steps: 8, around: 10, dent: 0.002 }), "#3f5f58");
  board(sign("ಬಸ್", "BUS", "#2d5580", "#ffffff", 360, 170), bx - 1.02, 1.3, bz + 0.05, 0.74, 0.35);
  yield;

  // Auto-rickshaw, green below and yellow above, waiting at the edge of the road
  const auto = new Group(), at = beside(-0.32)(0.36), along = middle.getTangentAt(0.36), turn = Math.atan2(-along.z, along.x);
  auto.position.copy(at);
  auto.rotation.y = turn;
  const ride = gather();
  ride.put(slab(0.92, 0.26, 0.56, 0.1), "#2f7a4c", { at: [-0.06, 0.29, 0] });
  ride.put(blob(0.24, 0.2, 0.22, { fine: 0.6 }), "#2f7a4c", { at: [0.42, 0.34, 0] });
  ride.put(slab(0.7, 0.13, 0.6, 0.06, { shape(p) { p.y += 0.035 * Math.cos(p.x * 3.2) * Math.cos(p.z * 4.4); } }), "#f0bb3d", { at: [-0.12, 0.83, 0], low: 0.05 });
  ride.put(slab(0.09, 0.42, 0.56, 0.04), "#f0bb3d", { at: [-0.46, 0.6, 0] });
  for (const s of [-1, 1]) {
    ride.put(roll([[0.34, 0.42, s * 0.24], [0.2, 0.8, s * 0.24]], () => 0.022, { steps: 6, around: 8, dent: 0 }), "#23402f");
    ride.put(roll([[-0.12, 0.42, s * 0.265], [-0.12, 0.8, s * 0.265]], () => 0.018, { steps: 6, around: 8, dent: 0 }), "#23402f");
  }
  ride.put(slab(0.34, 0.1, 0.46, 0.04), "#5b3c2b", { at: [-0.26, 0.47, 0] });
  ride.put(slab(0.07, 0.26, 0.44, 0.03), "#5b3c2b", { at: [-0.4, 0.6, 0] });
  for (const [x, z] of [[-0.32, 0.26], [-0.32, -0.26], [0.46, 0]]) {
    const wheel = new CylinderGeometry(0.135, 0.135, 0.085, 22);
    wheel.rotateX(Math.PI / 2);
    ride.put(knead(wheel, { dent: 0.002 }), "#2c2927", { at: [x, 0.135, z], low: 0 });
    const hub = new CylinderGeometry(0.055, 0.055, 0.1, 14);
    hub.rotateX(Math.PI / 2);
    ride.put(knead(hub, { dent: 0 }), "#c9c2b4", { at: [x, 0.135, z], low: 0 });
  }
  ride.put(blob(0.045, 0.045, 0.03, { fine: 0.4, dent: 0 }), "#fff0c2", { at: [0.64, 0.36, 0], turn: [0, 1.57, 0], low: 0 });
  auto.userData = { ride };
  solids.push({ x: at.x, z: at.z, w: 0.98, d: 0.6, h: 0.5, turn });
  yield;

  // Trees: a jacaranda in flower, a coconut palm, and round green ones behind
  const crown = (x, y, z, r, tones, count, seed) => {
    for (let i = 0; i < count; i++) {
      const a = i * 2.4 + seed, far = i ? r * 0.62 : 0, k = r * (i ? 0.52 + hash(i, seed, 1) * 0.2 : 0.8);
      put(blob(k, k * 0.82, k, { fine: 0.62, dent: 0.05 * r, grain: 5 / r }), tones[i % tones.length], { at: [x + Math.cos(a) * far, y + (hash(i, seed, 2) - 0.4) * r * 0.5, z + Math.sin(a) * far], low: 0.26, thin: 0.05, shift: 0.12 });
    }
  };
  put(roll([[-4.7, 0, 2.85], [-4.64, 0.5, 2.8], [-4.74, 0.95, 2.76]], (t) => 0.13 - 0.05 * t, { steps: 16, around: 12 }), "#7d5a45");
  for (const [x, z] of [[-0.42, -0.1], [0.4, 0.12], [0.02, 0.35]]) put(roll([[-4.7, 0.78, 2.78], [-4.7 + x * 0.6, 1.05, 2.78 + z * 0.6], [-4.7 + x, 1.3, 2.78 + z]], (t) => 0.06 - 0.025 * t, { steps: 10, around: 8 }), "#7d5a45");
  crown(-4.7, 1.55, 2.78, 0.78, ["#9a86cf", "#8a74c2", "#ab99da", "#7f6bb8"], 8, 3);
  stands(-4.7, 2.78, 1.5, 1.3, 0.9, true);
  yield;
  for (const [x, z, y, r, seed] of [[-3.35, -3.35, 1.15, 0.62, 1], [-0.65, -3.2, 1.25, 0.66, 4], [2.75, -3.1, 1.1, 0.6, 6], [-5.65, -0.3, 0.72, 0.42, 2], [5.55, 2.7, 0.74, 0.46, 5]]) {
    put(roll([[x, 0, z], [x + 0.03, y * 0.8, z]], (t) => 0.1 - 0.03 * t, { steps: 8, around: 10 }), "#7d5a45");
    crown(x, y, z, r, ["#6f9366", "#5b8160", "#84a56d", "#4f7659"], 5, seed);
    stands(x, z, r * 1.7, r * 1.6, y * 0.6, true);
    yield;
  }
  const cx = 5.6, cz = -3.05;
  const stem = [[cx, 0, cz], [cx + 0.1, 0.9, cz], [cx + 0.02, 1.8, cz + 0.02], [cx - 0.12, 2.45, cz + 0.05]];
  put(roll(stem, (t) => 0.12 - 0.055 * t, { steps: 26, around: 12 }), "#9a7a58");
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2, c = Math.cos(a), s = Math.sin(a), frond = roll([[0, 0, 0], [c * 0.4, 0.17, s * 0.4], [c * 0.78, 0.02, s * 0.78], [c * 0.98, -0.28, s * 0.98]], (t) => 0.12 * Math.sin(Math.PI * Math.min(1, t * 0.94 + 0.05)) + 0.012, { steps: 16, around: 10, shape(p) { p.y = p.y * 0.4 + (0.17 * Math.sin(Math.hypot(p.x, p.z) * 2.9) - Math.hypot(p.x, p.z) ** 3 * 0.24) * 0.9; } });
    put(frond, i % 2 ? "#5f8a55" : "#789f5d", { at: [cx - 0.12, 2.46, cz + 0.05], low: 0, thin: 0.06 });
  }
  for (const [x, z] of [[0.1, 0.06], [-0.08, 0.1], [0.02, -0.1]]) put(blob(0.075, 0.085, 0.075, { fine: 0.4 }), "#8a6a3a", { at: [cx - 0.12 + x, 2.36, cz + 0.05 + z], low: 0 });
  stands(cx, cz, 0.5, 0.5, 0.7, true);
  yield;

  // Low bushes and stones on the grass in front
  for (const [x, z, k] of [[-2.6, 2.85, 1], [-1.95, 3.0, 0.7], [0.5, 2.95, 0.85], [4.3, 3.0, 0.75], [-3.2, 2.55, 0.6]]) {
    for (let i = 0; i < 3; i++) put(blob(0.2 * k, 0.16 * k, 0.19 * k, { fine: 0.5, dent: 0.03, grain: 7 }), ["#5b8160", "#6f9366", "#4f7659"][i], { at: [x + (i - 1) * 0.19 * k, 0.12 * k, z + (i % 2) * 0.1 * k], thin: 0.04, shift: 0.12 });
    for (let i = 0; i < 4; i++) put(blob(0.028, 0.026, 0.028, { fine: 0.3, dent: 0 }), i % 2 ? "#f0d9a4" : "#d98b8b", { at: [x + (i - 1.5) * 0.12 * k, 0.24 * k + (i % 2) * 0.03, z + 0.1], low: 0 });
    stands(x, z, 0.62 * k, 0.4 * k, 0.12);
  }
  for (const [x, z, k] of [[-0.9, 2.5, 0.11], [-0.7, 2.6, 0.07], [1.15, 2.45, 0.08], [5.2, 2.0, 0.09]]) {
    put(blob(k, k * 0.6, k * 0.85, { fine: 0.4, dent: 0.02, grain: 9 }), "#b5a58e", { at: [x, k * 0.35, z] });
    stands(x, z, k * 2, k * 1.7, 0.05);
  }
  yield;

  // Pots, and a rangoli before the last door
  for (const [x, z, c] of [[-5.2, -0.98, "#d98b8b"], [3.98, -1.02, "#e5c069"], [5.3, -1.04, "#d8693f"]]) {
    put(knead(new CylinderGeometry(0.11, 0.08, 0.16, 16, 2), { dent: 0.004 }), "#b05e3c", { at: [x, 0.1, z] });
    put(blob(0.13, 0.12, 0.13, { fine: 0.5, dent: 0.02, grain: 8 }), "#5b8160", { at: [x, 0.27, z] });
    for (let i = 0; i < 5; i++) put(blob(0.032, 0.028, 0.032, { fine: 0.3, dent: 0 }), c, { at: [x + Math.cos(i * 1.26) * 0.09, 0.33 + (i % 2) * 0.04, z + Math.sin(i * 1.26) * 0.09], low: 0 });
  }

  // Street lamps
  for (const t of [0.06, 0.3, 0.56, 0.8]) {
    const { x, z } = beside(PAVEMENT + 0.32)(t);
    put(roll([[x, 0, z], [x, 1.1, z], [x, 1.62, z + 0.03], [x, 1.76, z + 0.2], [x, 1.76, z + 0.36]], (k) => 0.036 - 0.012 * k, { steps: 26, around: 10, dent: 0.002 }), "#39564e");
    put(knead(new CylinderGeometry(0.05, 0.1, 0.09, 16), { dent: 0 }), "#39564e", { at: [x, 1.74, z + 0.38], low: 0 });
    lamps.push({ x, y: 1.68, z: z + 0.38 });
    solids.push({ x, z, w: 0.2, d: 0.2, h: 0.1 });
    yield;
  }
  return { solids, lamps, auto };
}

/** Shade where things meet the ground, shadows away from the sun, light through the leaves, pools under the lamps. */
function paintShade(solids, lamps) {
  const PX = 72;
  return paint(Math.round(W * PX), Math.round(D * PX), (g) => {
    const spot = (x, z, rx, rz, color, alpha, turn = 0) => {
      g.save();
      g.translate((x + W / 2) * PX, (z - MID + D / 2) * PX);
      g.rotate(-turn);
      g.scale(rx * PX, rz * PX);
      const fade = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      fade.addColorStop(0, `rgba(${color}, ${alpha})`);
      fade.addColorStop(0.5, `rgba(${color}, ${alpha * 0.62})`);
      fade.addColorStop(1, `rgba(${color}, 0)`);
      g.fillStyle = fade;
      g.fillRect(-1, -1, 2, 2);
      g.restore();
    };
    const DARK = "44, 40, 46", SUN = "255, 206, 128";
    for (const { x, z, w, d, h, tree, turn = 0 } of solids) {
      spot(x, z, w * 0.74, d * 0.8, DARK, tree ? 0.24 : 0.6, turn); // where it stands
      for (let i = 1; i <= 5; i++) spot(x + h * 0.15 * i, z - h * 0.02 * i, w * (0.56 + i * 0.035), d * (0.56 + i * 0.05), DARK, (tree ? 0.13 : 0.15) * (1 - i * 0.09), turn); // softer the further it falls
      if (tree) for (let i = 0; i < 12; i++) spot(x + 0.3 * h + (hash(i, 5, x * 9 | 0) - 0.5) * w * 1.1, z + (hash(i, 6, x * 9 | 0) - 0.5) * d * 1.1, 0.05 + hash(i, 7, 1) * 0.06, 0.04 + hash(i, 8, 1) * 0.04, SUN, 0.34);
    }
    for (const { x, z } of lamps) spot(x, z + 0.12, 1.05, 0.86, SUN, 0.34);
    for (let i = 0; i < 120; i++) { // fallen jacaranda flowers
      const a = hash(i, 1, 21) * 6.28, r = Math.sqrt(hash(i, 2, 21)) * 1.35;
      g.fillStyle = i % 3 ? "rgba(150, 130, 205, 0.85)" : "rgba(186, 170, 226, 0.85)";
      g.beginPath();
      g.ellipse((-4.6 + Math.cos(a) * r + W / 2) * PX, (2.72 + Math.sin(a) * r * 0.8 - MID + D / 2) * PX, 2.6, 1.7, a, 0, 7);
      g.fill();
    }
    g.save(); // rangoli
    g.translate((4.96 + W / 2) * PX, (-0.62 - MID + D / 2) * PX);
    g.strokeStyle = "rgba(255, 250, 240, 0.9)";
    g.lineWidth = 1.6;
    for (let i = 0; i < 8; i++) {
      g.rotate(Math.PI / 4);
      g.beginPath();
      g.ellipse(8.5, 0, 8.5, 4, 0, 0, 7);
      g.stroke();
    }
    g.restore();
  });
}

/** The figure that walks: a long shirt, a scarf and a small bag. */
function makeWalker(clay) {
  const walker = new Group(), body = gather();
  body.put(blob(0.12, 0.2, 0.1, { fine: 0.6, dent: 0.006, shape(p) { p.x *= 1 - 0.3 * smooth(0, 0.2, p.y); p.z *= 1 - 0.2 * smooth(0, 0.2, p.y); } }), "#d9853f", { at: [0, 0.38, 0] });
  body.put(blob(0.092, 0.098, 0.092, { fine: 0.6, dent: 0.003 }), "#a8704b", { at: [0, 0.655, 0.004], low: 0.1 });
  body.put(blob(0.102, 0.086, 0.1, { fine: 0.6, dent: 0.005 }), "#2f221d", { at: [0, 0.69, -0.022], low: 0 });
  body.put(blob(0.05, 0.05, 0.05, { fine: 0.4, dent: 0.003 }), "#2f221d", { at: [0, 0.68, -0.125], low: 0 });
  body.put(roll([[-0.085, 0.55, 0.03], [0, 0.525, 0.08], [0.085, 0.55, 0.03], [0.05, 0.56, -0.07], [-0.05, 0.56, -0.07], [-0.085, 0.55, 0.03]], () => 0.028, { steps: 26, around: 10, dent: 0.002 }), "#2f7d6b", { low: 0 });
  body.put(slab(0.05, 0.13, 0.12, 0.022), "#7a4a30", { at: [0.135, 0.33, -0.01] });
  walker.add(body.mesh(clay));
  const limb = (x, y, long, thick, color, foot) => {
    const g = new Group(), part = gather();
    g.position.set(x, y, 0);
    part.put(roll([[0, 0, 0], [0, -long, 0]], () => thick, { steps: 10, around: 10, dent: 0.002 }), color, { low: 0.15 });
    if (foot) part.put(blob(0.036, 0.026, 0.056, { fine: 0.4, dent: 0 }), "#5b3c2b", { at: [0, -long, 0.02], low: 0 });
    g.add(part.mesh(clay));
    walker.add(g);
    return g;
  };
  const legs = [-1, 1].map((s) => limb(s * 0.048, 0.24, 0.205, 0.034, "#f0e2c8", true)), arms = [-1, 1].map((s) => limb(s * 0.108, 0.5, 0.19, 0.026, "#d9853f", false));
  return {
    walker,
    swing(phase, much) {
      legs.forEach((leg, i) => (leg.rotation.x = Math.sin(phase + i * Math.PI) * 0.62 * much));
      arms.forEach((arm, i) => (arm.rotation.x = -Math.sin(phase + i * Math.PI) * 0.46 * much));
      walker.position.y = 0.06 + Math.abs(Math.sin(phase)) * 0.018 * much;
      walker.scale.set(1 - 0.02 * much, 1 + 0.03 * much, 1);
    },
  };
}

export async function createStreet(host, { dark = document.documentElement.dataset.theme === "dark" } = {}) {
  if (!host) return null;
  const still = stillness(), canvas = document.createElement("canvas");
  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power" });
  } catch {
    return null;
  }
  renderer.debug.checkShaderErrors = false; // asking for them stops the page until the chip answers
  const ratio = Math.min(devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(ratio);
  renderer.setClearColor(0, 0);
  renderer.toneMapping = NeutralToneMapping;
  canvas.setAttribute("aria-hidden", "true");
  // The signs are painted with the page's own letters: they have to be there first.
  await Promise.race([Promise.all([document.fonts.load('800 40px "Vigilia"', "TEA"), document.fonts.load('40px "Vigilia Kannada"', "ಚಹಾ")]), new Promise((go) => setTimeout(go, 1500))]).catch(() => {});
  resetSeeds();

  const scene = new Scene(), world = new Group(), camera = new OrthographicCamera(-8, 8, 8, -8, 0.1, 90), BASE = [9.4, 9.6, 17];
  camera.position.set(...BASE);
  camera.lookAt(0, 0.35, 0);
  camera.updateMatrixWorld();
  scene.add(world);

  // The same dusk sky as the companions: warm where the sun reaches, teal in the shade
  const generator = new PMREMGenerator(renderer), sky = duskSky(dark);
  scene.environment = generator.fromEquirectangular(sky).texture;
  scene.environmentIntensity = dark ? 0.6 : 0.75;
  generator.dispose();
  const SUN = new Vector3(-0.72, 0.62, 0.5).normalize(), sun = new DirectionalLight(dark ? "#ffcf98" : "#ffdfb0", dark ? 1.7 : 2.7);
  sun.position.copy(SUN).multiplyScalar(10);
  scene.add(sun, new HemisphereLight(dark ? "#6d9ea4" : "#c4dedd", dark ? "#3c332c" : "#b99a78", dark ? 0.75 : 0.8));

  const heights = clayHeights(), clay = clayMaterial({
    heights: { value: heights }, bump: { value: 0.012 }, prints: { value: 0.62 }, rimTint: { value: new Color("#ffc184").multiplyScalar(dark ? 0.4 : 0.14) },
    sunView: { value: SUN.clone().transformDirection(camera.matrixWorldInverse) }, rimView: { value: new Vector3(0.9, 0.3, 0.1).normalize() },
  });
  await rest();
  // Window panes: the evening sky in them, and warm light behind the lit ones
  const reflected = paint(64, 64, (g) => {
    const fade = g.createLinearGradient(0, 0, 40, 64);
    for (const [at, color] of [[0, "#5e8f97"], [0.5, "#a9c8bd"], [0.72, "#ffd39a"], [1, "#d98d5c"]]) fade.addColorStop(at, color);
    g.fillStyle = fade;
    g.fillRect(0, 0, 64, 64);
  });
  const warm = paint(64, 64, (g) => {
    const fade = g.createRadialGradient(34, 26, 4, 32, 32, 46);
    for (const [at, color] of [[0, "#ffe6ae"], [0.6, "#f7bd68"], [1, "#d98f42"]]) fade.addColorStop(at, color);
    g.fillStyle = fade;
    g.fillRect(0, 0, 64, 64);
  });
  const panes = new MeshStandardMaterial({ map: reflected, emissive: 0xffffff, emissiveMap: reflected, emissiveIntensity: 0.3, roughness: 0.12 });
  const glow = new MeshStandardMaterial({ map: warm, emissive: 0xffffff, emissiveMap: warm, emissiveIntensity: dark ? 0.75 : 0.5, roughness: 0.2 });

  const kept = gather(), steps = build(kept, world, { panes, glow, dark });
  let step = steps.next();
  for (let from = performance.now(); !step.done; step = steps.next()) if (performance.now() - from > 7) {
    await rest();
    from = performance.now();
  }
  const { solids, lamps, auto } = step.value;
  world.add(kept.mesh(clay));
  auto.add(auto.userData.ride.mesh(clay));
  world.add(auto);
  await rest();

  for (const [offset, half, y, { color, bumps }] of [[0, 0.63, 0.012, paintRoad()], [PAVEMENT, 0.27, 0.052, paintPavement()]]) {
    world.add(new Mesh(strip(offset, half, y), new MeshStandardMaterial({ map: color, bumpMap: bumps, bumpScale: 1.4, roughness: 0.96, side: DoubleSide })));
  }
  const kerb = gather();
  for (const [offset, y] of [[0.665, 0.028], [-0.665, 0.018]]) {
    const line = beside(offset, y);
    kerb.put(roll(Array.from({ length: 13 }, (_, i) => line(0.012 + (i / 12) * 0.976).toArray()), () => 0.042, { steps: 90, around: 8, dent: 0.004 }), "#dcc9a8", { low: 0.3 });
  }
  world.add(kerb.mesh(clay));
  await rest();
  const shade = new Mesh(new PlaneGeometry(W, D), new MeshBasicMaterial({ map: paintShade(solids, lamps), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  shade.rotation.x = -Math.PI / 2;
  shade.position.set(0, 0.06, MID);
  world.add(shade);

  // Lamps: a warm bulb, a small halo, and a faint cone of light in the evening air
  const halo = round("rgba(255, 224, 160, 0.95)", "rgba(255, 196, 110, 0)"), halos = [], bulb = new MeshBasicMaterial({ color: "#ffe9b8", toneMapped: false });
  const beam = new MeshBasicMaterial({ map: paint(4, 64, (g) => {
    const fade = g.createLinearGradient(0, 0, 0, 64);
    fade.addColorStop(0, "rgba(255, 214, 140, 0.5)");
    fade.addColorStop(1, "rgba(255, 214, 140, 0)");
    g.fillStyle = fade;
    g.fillRect(0, 0, 4, 64);
  }), transparent: true, opacity: dark ? 0.6 : 0.34, depthWrite: false, side: DoubleSide, ...(dark && { blending: AdditiveBlending }), toneMapped: false });
  const cone = new CylinderGeometry(0.07, 0.62, 1.6, 28, 1, true), ball = blob(0.062, 0.062, 0.062, { fine: 0.4, dent: 0 });
  lamps.forEach(({ x, y, z }, i) => {
    const light = new Mesh(ball, bulb), air = new Mesh(cone, beam), sprite = new Sprite(new SpriteMaterial({ map: halo, transparent: true, depthWrite: false, toneMapped: false, opacity: 0.7 }));
    light.position.set(x, y, z);
    air.position.set(x, y - 0.8, z);
    sprite.position.set(x, y, z);
    sprite.scale.setScalar(0.62);
    world.add(light, air, sprite);
    halos.push({ sprite, phase: i * 1.7 });
  });

  // The walker, with a trail that fades behind
  const { walker, swing } = makeWalker(clay), way = beside(PAVEMENT, 0.06), foot = new Mesh(new PlaneGeometry(0.62, 0.5), new MeshBasicMaterial({ map: round("rgba(40, 34, 38, 0.5)", "rgba(40, 34, 38, 0)"), transparent: true, depthWrite: false }));
  walker.scale.setScalar(1);
  foot.rotation.x = -Math.PI / 2;
  world.add(walker, foot);
  const softDot = round("rgba(255, 255, 255, 1)", "rgba(255, 255, 255, 0)");
  const points = (count, size, map = softDot) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute("color", new BufferAttribute(new Float32Array(count * 4), 4));
    const swarm = new Points(geometry, new PointsMaterial({ size: size * ratio, map, vertexColors: true, transparent: true, depthWrite: false, sizeAttenuation: false, toneMapped: false }));
    swarm.frustumCulled = false;
    world.add(swarm);
    const { position, color } = geometry.attributes, tint = new Color();
    return {
      set(i, x, y, z, shadeOf, alpha) {
        position.setXYZ(i, x, y, z);
        tint.set(shadeOf);
        color.setXYZW(i, tint.r, tint.g, tint.b, alpha);
      },
      done: () => (position.needsUpdate = color.needsUpdate = true),
    };
  };
  const TRAIL = 30, PETALS = 18, LEAVES = 8, FLIES = 14, STEAM = 8; // 78 points in all
  const trail = points(TRAIL, 9), steam = points(STEAM, 17), flies = points(FLIES, 9);
  const petal = paint(32, 32, (g) => {
    g.fillStyle = "#ffffff";
    g.translate(16, 16);
    g.rotate(0.7);
    g.beginPath();
    g.ellipse(0, 0, 13, 6, 0, 0, 7);
    g.fill();
  });
  const falling = points(PETALS + LEAVES, 6, petal);
  function air(t) {
    for (let i = 0; i < PETALS; i++) {
      const fall = (t * 0.06 + i / PETALS) % 1;
      falling.set(i, -4.7 + (hash(i, 1, 4) - 0.5) * 1.5 + fall * 0.9 + Math.sin(t * 0.9 + i) * 0.12, 1.7 * (1 - fall) + 0.08, 2.75 + (hash(i, 2, 4) - 0.5) * 1.2, i % 2 ? "#9a86cf" : "#b7a7e2", Math.min(1, (1 - fall) * 5, fall * 8));
    }
    for (let i = 0; i < LEAVES; i++) {
      const fall = (t * 0.05 + i / LEAVES) % 1, tree = [[-3.3, -2.6], [-0.6, -2.5], [2.8, -2.4], [5.5, 2.7]][i % 4];
      falling.set(PETALS + i, tree[0] + fall * 1.4 + Math.sin(t + i * 2) * 0.2, 1.5 * (1 - fall) + 0.08, tree[1] + Math.cos(t * 0.7 + i) * 0.25, i % 2 ? "#c08b3e" : "#8a9a4c", Math.min(1, (1 - fall) * 5, fall * 8));
    }
    for (let i = 0; i < STEAM; i++) {
      const up = (t * 0.22 + i / STEAM) % 1;
      steam.set(i, -2.0 + Math.sin(t * 1.1 + i * 0.8) * 0.05 * (1 + up), 0.86 + up * 0.5, -1.0, "#fff6e6", 0.42 * Math.sin(Math.PI * up));
    }
    for (let i = 0; i < FLIES; i++) flies.set(i, (hash(i, 1, 6) - 0.5) * 10.5 + Math.sin(t * 0.5 + i * 2) * 0.35, 0.4 + hash(i, 2, 6) * 1.5 + Math.cos(t * 0.6 + i) * 0.16, (hash(i, 3, 6) - 0.4) * 6 + Math.cos(t * 0.4 + i) * 0.3, "#ffd27a", (dark ? 0.9 : 0.55) * (0.5 + 0.5 * Math.sin(t * 1.7 + i * 1.9)));
    for (const swarm of [falling, steam, flies]) swarm.done();
  }

  let raf = 0, shown = true, held = false, lost = false, ready = false, last = 0, phase = 0, much = 0, at = STOPS.depart, target = at, tilt = 0, side = 0, aimTilt = 0, aimSide = 0;
  const wake = () => {
    if (ready && !raf && !document.hidden && shown && !held && !lost) raf = requestAnimationFrame(draw);
  };
  function draw(now) {
    raf = 0;
    if (document.hidden || !shown || held || lost) return;
    const quiet = still.matches;
    if (last && now - last < FRAME_MS - 4 && !quiet) return wake();
    const dt = last ? Math.min(0.06, (now - last) / 1000) : 0.033, t = quiet ? 2 : now / 1000;
    last = now;
    // An even pace with a soft start and end
    const left = target - at, speed = Math.sign(left) * Math.min(0.13, Math.abs(left) * 2.4 + 0.004);
    if (quiet || Math.abs(left) < 0.002) at = target;
    else at += speed * dt;
    const pace = quiet || at === target ? 0 : Math.min(1, Math.abs(speed) / 0.1);
    much += (pace - much) * (quiet ? 1 : Math.min(1, dt * 8));
    phase += dt * 9.5 * much;
    const p = way(at), dir = middle.getTangentAt(at);
    walker.position.set(p.x, p.y, p.z);
    swing(phase, much);
    const facing = Math.atan2(dir.x, dir.z) + (left < -0.002 ? Math.PI : 0), rested = facing - 0.85 * (1 - much); // it turns to the reader when it stands
    walker.rotation.y += (rested - walker.rotation.y) * (quiet ? 1 : Math.min(1, dt * 6));
    foot.position.set(p.x + 0.07, 0.064, p.z);
    for (let i = 0; i < TRAIL; i++) {
      const behind = i * 0.0125 + 0.012, spot = way(Math.max(0.012, at - behind));
      trail.set(i, spot.x, 0.075, spot.z, "#f3b85c", at - behind < 0.012 ? 0 : 0.9 * (1 - i / TRAIL) ** 1.4);
    }
    trail.done();
    const ease = quiet ? 1 : Math.min(1, dt * 5);
    tilt += (aimTilt - tilt) * ease;
    side += (aimSide - side) * ease;
    world.rotation.set(tilt, side + (quiet ? 0 : Math.sin(t * 0.22) * 0.035), 0);
    for (const { sprite, phase: own } of halos) sprite.material.opacity = 0.62 + (quiet ? 0 : Math.sin(t * 1.4 + own) * 0.08);
    air(t);
    renderer.render(scene, camera);
    host.dataset.rendered = "true";
    if (!quiet) wake();
  }

  const size = () => {
    const w = host.clientWidth, h = host.clientHeight;
    if (w < 1 || h < 1) return;
    const span = Math.max(3.55, (15.2 / 2) * (h / w));
    Object.assign(camera, { left: (-span * w) / h, right: (span * w) / h, top: span + 0.25, bottom: -span + 0.25 });
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    last = 0;
    if (ready && !document.hidden) draw(performance.now());
  };
  const fine = matchMedia("(pointer: fine)");
  const lean = (event) => {
    if (still.matches || !fine.matches) return;
    const box = host.getBoundingClientRect();
    aimTilt = ((event.clientY - box.top) / box.height - 0.5) * 0.07;
    aimSide = ((event.clientX - box.left) / box.width - 0.5) * 0.16;
  };
  const level = () => {
    aimTilt = aimSide = 0;
  };
  const back = () => {
    last = 0;
    wake();
  };
  host.append(canvas);
  const sizes = new ResizeObserver(size), sight = new IntersectionObserver(([entry]) => {
    shown = Boolean(entry?.isIntersecting);
    back();
  });
  sizes.observe(host);
  sight.observe(host);
  host.addEventListener("pointermove", lean, { passive: true });
  host.addEventListener("pointerleave", level);
  document.addEventListener("visibilitychange", back);
  still.addEventListener("change", back);
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    lost = true;
    delete host.dataset.rendered; // the picture comes back
  });
  canvas.addEventListener("webglcontextrestored", () => {
    lost = false;
    size();
  });
  size();
  try {
    await renderer.compileAsync(scene, camera); // beside the page, which stays quick meanwhile
  } catch {
    /* it is prepared with the first picture instead */
  }
  ready = true;
  wake();

  return {
    step(name) {
      target = STOPS[name] ?? STOPS.depart;
      back();
    },
    /** Stands still while another 3D picture on the page is the one being looked at. */
    hold(yes) {
      if (held === yes) return;
      held = yes;
      back();
    },
    destroy() {
      lost = true;
      cancelAnimationFrame(raf);
      sizes.disconnect();
      sight.disconnect();
      host.removeEventListener("pointermove", lean);
      host.removeEventListener("pointerleave", level);
      document.removeEventListener("visibilitychange", back);
      still.removeEventListener("change", back);
      scene.traverse(({ geometry, material }) => {
        geometry?.dispose();
        for (const map of [material?.map, material?.bumpMap, material?.emissiveMap]) map?.dispose();
        material?.dispose();
      });
      heights.dispose();
      sky.dispose();
      renderer.dispose();
      canvas.remove();
      delete host.dataset.rendered;
    },
  };
}
