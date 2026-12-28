// Three small clay things for the cards of the front page. Only used by render-companions.mjs, never by a page.

import { CylinderGeometry, Color, DirectionalLight, HemisphereLight, Mesh, MeshBasicMaterial, NeutralToneMapping, PMREMGenerator, PerspectiveCamera, PlaneGeometry, CanvasTexture, SRGBColorSpace, Scene, Vector3, WebGLRenderer } from "/vendor/three/three.js";
import { blob, clayHeights, clayMaterial, duskSky, gather, knead, resetSeeds, roll, slab, smooth } from "/src/three/clay.js";

const GREEN = "#3f7a62", CREAM = "#f1e2c6", GOLD = "#e0a63e", ORANGE = "#cf7046", BROWN = "#6e4530";

const THINGS = {
  sound(put) { // a microphone, and the sound that reaches it
    const lean = [0, 0, -0.42];
    put(blob(0.46, 0.5, 0.46, { fine: 1, dent: 0.012 }), "#55706a", { at: [-0.16, 1.42, 0], turn: lean, low: 0.1 });
    for (const y of [-0.2, 0, 0.2]) {
      const r = Math.sqrt(1 - (y / 0.5) ** 2) * 0.465, ring = Array.from({ length: 13 }, (_, i) => [Math.cos((i / 12) * 6.2832) * r, y, Math.sin((i / 12) * 6.2832) * r]);
      put(roll(ring, () => 0.024, { steps: 60, around: 10, dent: 0.002 }), "#435b55", { at: [-0.16, 1.42, 0], turn: lean, low: 0 });
    }
    put(knead(new CylinderGeometry(0.36, 0.33, 0.16, 40, 3), { dent: 0.006 }), GOLD, { at: [-0.36, 0.97, 0], turn: lean, low: 0 });
    put(roll([[-0.38, 0.92, 0], [-0.56, 0.5, 0], [-0.72, 0.17, 0]], (t) => 0.27 - 0.09 * t, { steps: 30, around: 30 }), GREEN);
    [0.34, 0.6, 0.86].forEach((r, i) => put(roll([-0.62, -0.3, 0, 0.3, 0.62].map((a) => [-0.16 + Math.cos(a + 0.3) * (r * 0.9 + 0.36), 1.42 + Math.sin(a + 0.3) * (r * 0.9 + 0.36), 0.05]), () => 0.055, { steps: 26, around: 14 }), [ORANGE, GOLD, CREAM][i], { low: 0 }));
  },
  movement(put) { // a pair of sandals in the middle of a step
    for (const [x, z, y, turn, tip] of [[-0.46, 0.2, 0.1, 0.1, 0], [0.5, -0.24, 0.5, -0.08, 0.42]]) {
      const at = [x, y, z], place = { at, turn: [tip, turn, 0], low: 0 };
      // Round at both ends, narrow in the middle, flat below and above
      const sole = (w, h, d, lift) => blob(w, h, d, { fine: 1.2, dent: 0.008, shape(p) { p.x *= 1 - 0.26 * Math.exp(-(((p.z + 0.1) / 0.3) ** 2)); p.x *= 1 + 0.12 * smooth(-0.1, 0.6, p.z); p.y = Math.sign(p.y) * Math.min(Math.abs(p.y), h * 0.55) + lift; } });
      put(sole(0.44, 0.15, 0.92, 0), BROWN, place);
      put(sole(0.41, 0.11, 0.88, 0.1), "#dcab78", place);
      for (const s of [-1, 1]) put(roll([[0, 0.14, 0.5], [s * 0.12, 0.31, 0.32], [s * 0.27, 0.27, 0.08], [s * 0.33, 0.06, -0.1]], () => 0.07, { steps: 28, around: 16 }), GREEN, place);
    }
  },
  route(put) { // a pin on a small piece of ground with a path
    put(slab(1.95, 0.24, 1.5, 0.12, { dent: 0.02 }), "#8aa069", { at: [0, 0.12, 0] });
    put(roll([[-0.98, 0.21, 0.42], [-0.5, 0.21, 0.5], [-0.12, 0.21, 0.12], [0.3, 0.21, 0.04], [0.94, 0.21, -0.36]], () => 0.12, { steps: 40, around: 16, shape(p) { p.y = 0.21 + (p.y - 0.21) * 0.42; } }), CREAM, { low: 0 });
    const pin = blob(0.44, 0.44, 0.4, { fine: 1.1, dent: 0.01, shape(p) { if (p.y < 0) { const k = smooth(0, 1, -p.y / 0.44); p.x *= 1 - 0.8 * k; p.z *= 1 - 0.8 * k; p.y *= 1 + 1.05 * k; } } });
    put(pin, ORANGE, { at: [0.12, 1.16, 0.06], low: 0.24 });
    put(blob(0.17, 0.17, 0.07, { fine: 0.7, dent: 0.004 }), CREAM, { at: [0.12, 1.2, 0.44], low: 0 });
    for (const [x, z, k] of [[-0.66, -0.4, 0.2], [0.7, 0.42, 0.15], [-0.42, -0.52, 0.13]]) put(blob(k, k * 0.95, k, { fine: 0.6, dent: 0.03, grain: 8 }), "#5b8160", { at: [x, 0.22 + k * 0.7, z] });
  },
};

export function drawThing(name, size) {
  resetSeeds();
  const canvas = document.createElement("canvas"), renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(size * 2, size * 2, false);
  renderer.setClearColor(0, 0);
  renderer.toneMapping = NeutralToneMapping;
  const scene = new Scene(), camera = new PerspectiveCamera(name === "movement" ? 22 : 25, 1, 0.1, 40), generator = new PMREMGenerator(renderer), SUN = new Vector3(-0.6, 0.75, 0.55).normalize();
  camera.position.set(1.3, 3.1, 5.9);
  camera.lookAt(0, { sound: 1.08, movement: 0.42, route: 0.92 }[name], 0);
  camera.updateMatrixWorld();
  scene.environment = generator.fromEquirectangular(duskSky(false)).texture;
  scene.environmentIntensity = 0.7;
  const sun = new DirectionalLight("#ffe9cc", 2.6);
  sun.position.copy(SUN);
  scene.add(sun, new HemisphereLight("#d6e6e3", "#cda888", 0.8));
  const clay = clayMaterial({ heights: { value: clayHeights() }, bump: { value: 0.0105 }, prints: { value: 0.78 }, rimTint: { value: new Color("#ffd9a6").multiplyScalar(0.3) }, sunView: { value: SUN.clone().transformDirection(camera.matrixWorldInverse) }, rimView: { value: new Vector3(0.9, 0.42, 0.1).transformDirection(camera.matrixWorldInverse) } });
  const parts = gather();
  THINGS[name]((geometry, color, options) => parts.put(geometry, color, { shift: 0.03, ...options }));
  const soft = document.createElement("canvas"), g = soft.getContext("2d");
  soft.width = soft.height = 128;
  const fade = g.createRadialGradient(64, 64, 6, 64, 64, 64);
  for (const [at, a] of [[0, 0.36], [0.45, 0.2], [1, 0]]) fade.addColorStop(at, `rgba(46, 32, 26, ${a})`);
  g.fillStyle = fade;
  g.fillRect(0, 0, 128, 128);
  const floor = new Mesh(new PlaneGeometry(2.5, 1.7), new MeshBasicMaterial({ map: Object.assign(new CanvasTexture(soft), { colorSpace: SRGBColorSpace }), transparent: true, depthWrite: false }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(name === "sound" ? -0.5 : 0.14, 0, 0.02);
  scene.add(parts.mesh(clay), floor);
  renderer.render(scene, camera);
  const small = Object.assign(document.createElement("canvas"), { width: size, height: size }), ink = small.getContext("2d");
  ink.imageSmoothingQuality = "high";
  ink.drawImage(canvas, 0, 0, size, size);
  renderer.dispose();
  return small.toDataURL("image/webp", 0.86);
}
