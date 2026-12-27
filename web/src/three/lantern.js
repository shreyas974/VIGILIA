/**
 * The lantern on the Overview page: a brass lamp hanging over a street at dusk, with the V on its
 * glass and the flame burning in the V. It sways a little, leans toward the cursor, and burns
 * brighter while "Get ready to walk" is pointed at.
 *
 * `mountLantern(container, { trigger })` adds a canvas and returns `{ destroy }`, or null without
 * WebGL (the drawn lantern in the page then stays). It draws at most 30 times a second, only while
 * it is on screen and the tab is open. With prefers-reduced-motion it is drawn once and hangs still.
 */

import {
  ACESFilmicToneMapping, AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, Color,
  CylinderGeometry, DirectionalLight, DoubleSide, ExtrudeGeometry, Group, HemisphereLight, LatheGeometry,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, PMREMGenerator, PerspectiveCamera,
  PointLight, Points, PointsMaterial, RoomEnvironment, SRGBColorSpace, Scene, Shape, SphereGeometry,
  SplineCurve, Sprite, SpriteMaterial, TorusGeometry, Vector2, WebGLRenderer,
} from "/vendor/three/three.js";
import { stillness } from "../ui/graphics.js";

const FRAME_MS = 1000 / 30;
const BRASS = { color: 0xc58f42, metalness: 0.88, roughness: 0.34, flatShading: true };
const ENAMEL = { color: 0x235443, metalness: 0.42, roughness: 0.46, flatShading: true };
/** The logo, as in the page header (40 x 34 units, y down). */
const V = [[3, 3], [12, 3], [20, 21], [28, 3], [37, 3], [24, 31], [16, 31]];
/** Rooflines behind the lantern, as shares of the width: [x, width, height, windows]. */
const HOUSES = [[0.0, 0.1, 0.17, 1], [0.11, 0.12, 0.25, 2], [0.24, 0.09, 0.19, 1], [0.66, 0.11, 0.2, 2], [0.78, 0.13, 0.27, 2], [0.92, 0.1, 0.18, 1]];

/** A soft round spot of light, drawn once and used by the glow and the fireflies. */
function spot() {
  const canvas = Object.assign(document.createElement("canvas"), { width: 128, height: 128 });
  const ink = canvas.getContext("2d");
  const fade = ink.createRadialGradient(64, 64, 0, 64, 64, 64);
  fade.addColorStop(0, "rgba(255,255,255,1)");
  fade.addColorStop(0.22, "rgba(255,255,255,0.5)");
  fade.addColorStop(0.55, "rgba(255,255,255,0.12)");
  fade.addColorStop(1, "rgba(255,255,255,0)");
  ink.fillStyle = fade;
  ink.fillRect(0, 0, 128, 128);
  return new CanvasTexture(canvas);
}

/** Dusk over a row of homes with lit windows; painted again for each size, so nothing stretches. */
function paintDusk(canvas, width, height) {
  Object.assign(canvas, { width, height });
  const ink = canvas.getContext("2d");
  const sky = ink.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, "#0c1d18");
  sky.addColorStop(0.5, "#16352b");
  sky.addColorStop(0.78, "#4a4229");
  sky.addColorStop(1, "#6a4c27");
  ink.fillStyle = sky;
  ink.fillRect(0, 0, width, height);
  const ground = height * 0.86;
  for (const [x, w, h, windows] of HOUSES) {
    const left = x * width, wide = w * width, top = ground - h * height, roof = Math.min(height * 0.07, wide * 0.3);
    ink.fillStyle = "#0f251e";
    ink.beginPath();
    ink.moveTo(left, ground);
    ink.lineTo(left, top + roof);
    ink.lineTo(left + wide / 2, top);
    ink.lineTo(left + wide, top + roof);
    ink.lineTo(left + wide, ground);
    ink.fill();
    const pane = Math.max(3, Math.min(wide * 0.16, height * 0.05));
    ink.fillStyle = "#f0b862";
    for (let i = 0; i < windows; i++) {
      ink.fillRect(left + (wide * (i + 1)) / (windows + 1) - pane / 2, top + roof + h * height * 0.22, pane, pane * 1.25);
    }
  }
  ink.fillStyle = "#0c1f19";
  ink.fillRect(0, ground, width, height - ground);
}

function mesh(parent, geometry, material, y = 0) {
  const part = new Mesh(geometry, material);
  part.position.y = y;
  parent.add(part);
  return part;
}

/** The lamp itself, hanging from (0, 0): cap, posts, glass, base, candle and the V. */
function buildLamp() {
  const lamp = new Group();
  const brass = new MeshStandardMaterial(BRASS);
  const enamel = new MeshStandardMaterial(ENAMEL);
  const drop = -2.35; // the middle of the glass below the hook
  const body = new Group();
  body.position.y = drop;
  body.rotation.y = Math.PI / 6; // a flat pane to the front
  lamp.add(body);

  for (let i = 0; i < 5; i++) {
    const link = mesh(lamp, new TorusGeometry(0.075, 0.018, 8, 20), brass, 0.42 - i * 0.12);
    link.rotation.y = i % 2 ? Math.PI / 2 : 0;
  }
  mesh(lamp, new TorusGeometry(0.2, 0.034, 10, 36), brass, drop + 1.92); // handle
  mesh(body, new SphereGeometry(0.1, 16, 12), brass, 1.68);
  mesh(body, new CylinderGeometry(0.2, 0.3, 0.2, 6), enamel, 1.55);
  mesh(body, new CylinderGeometry(0.3, 0.94, 0.42, 6), enamel, 1.25);
  mesh(body, new CylinderGeometry(0.97, 0.97, 0.07, 6), brass, 1.02);
  mesh(body, new CylinderGeometry(0.8, 0.8, 0.07, 6), brass, -0.93);
  mesh(body, new CylinderGeometry(0.86, 1, 0.17, 6), enamel, -1.05);
  mesh(body, new CylinderGeometry(1.03, 1.03, 0.05, 6), brass, -1.16);
  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI) / 3;
    const post = mesh(body, new CylinderGeometry(0.036, 0.036, 1.92, 8), brass, 0.05);
    post.position.x = Math.sin(angle) * 0.78;
    post.position.z = Math.cos(angle) * 0.78;
  }
  const glass = mesh(body, new CylinderGeometry(0.75, 0.75, 1.9, 6, 1, true), new MeshStandardMaterial({
    color: 0xffe6bb, emissive: 0xf2a54a, emissiveIntensity: 0.16, roughness: 0.06,
    transparent: true, opacity: 0.17, side: DoubleSide, depthWrite: false, flatShading: true,
  }), 0.05);
  glass.renderOrder = 3;

  const shape = new Shape(V.map(([x, y]) => new Vector2((x - 20) * 0.019, (17 - y) * 0.019)));
  // Drawn after the glow, so that the V stays a clear shape in front of the flame
  const ink = new MeshStandardMaterial({ ...BRASS, color: 0x8a5a1f, transparent: true });
  const mark = mesh(lamp, new ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2 }), ink, drop - 0.34);
  mark.position.z = 0.64;
  mark.renderOrder = 5;
  mesh(body, new CylinderGeometry(0.2, 0.22, 0.56, 28), new MeshStandardMaterial({ color: 0xf1dcb4, emissive: 0xd98a35, emissiveIntensity: 0.35, roughness: 0.7 }), -0.62);

  // The flame: a drop, turned from its outline, with a brighter heart
  const outline = [[0, 0], [0.09, 0.05], [0.13, 0.16], [0.112, 0.29], [0.06, 0.44], [0, 0.62]].map(([x, y]) => new Vector2(x, y));
  const drops = new LatheGeometry(new SplineCurve(outline).getPoints(24), 24);
  const flame = new Group();
  flame.position.y = drop - 0.3;
  const outer = mesh(flame, drops, new MeshBasicMaterial({ color: 0xffb648, toneMapped: false }));
  mesh(flame, drops, new MeshBasicMaterial({ color: 0xfff3cf, toneMapped: false }), 0.03).scale.set(0.55, 0.62, 0.55);
  outer.scale.setScalar(1);
  lamp.add(flame);
  return { lamp, flame, drop };
}

export function mountLantern(container, { trigger = null } = {}) {
  if (!container) return null;
  let renderer;
  try {
    renderer = new WebGLRenderer({ antialias: true, powerPreference: "low-power" });
  } catch {
    return null;
  }
  renderer.debug.checkShaderErrors = false; // asking for them stops the page until the chip answers
  const still = stillness();
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  const canvas = renderer.domElement;
  canvas.className = "v3d";
  canvas.setAttribute("aria-hidden", "true");

  const scene = new Scene();
  const environment = new PMREMGenerator(renderer);
  scene.environment = environment.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.42;
  environment.dispose();
  const dusk = document.createElement("canvas");

  const camera = new PerspectiveCamera(28, 2, 0.1, 40);
  camera.position.set(0, 0.1, 9.2);

  const { lamp, flame, drop } = buildLamp();
  lamp.position.y = 2.3; // hung from above the picture
  scene.add(lamp);

  const rim = new DirectionalLight(0xa9dcc6, 1.5);
  rim.position.set(-4, 3, 4);
  const fire = new PointLight(0xffb258, 14, 9, 1.7);
  fire.position.y = drop;
  lamp.add(fire);
  scene.add(rim, new HemisphereLight(0xb9dccd, 0x5a3a18, 0.7));

  const light = spot();
  const glow = (size, color, opacity) => {
    const sprite = new Sprite(new SpriteMaterial({ map: light, color, opacity, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending, toneMapped: false }));
    sprite.scale.setScalar(size);
    sprite.position.y = drop;
    lamp.add(sprite);
    return sprite;
  };
  const halo = glow(7.4, 0xe8973c, 0.42);
  halo.renderOrder = -1; // behind the lamp
  const near = glow(2.3, 0xffc877, 0.62);
  near.renderOrder = 4;

  // Fireflies: gold and sage, rising slowly around the lamp
  const FLIES = 34;
  const flies = Array.from({ length: FLIES }, (_, i) => {
    const turn = (i * 2.399963) % (Math.PI * 2); // spread evenly, the same on every visit
    return { x: Math.cos(turn) * (1.5 + (i % 7) * 0.42), y: ((i * 0.618) % 1) * 4.4, z: Math.sin(turn) * 1.6, speed: 0.07 + (i % 5) * 0.022, phase: i * 1.7 };
  });
  const spots = new Float32Array(FLIES * 3);
  const tints = new Float32Array(FLIES * 3);
  flies.forEach((_, i) => new Color(i % 4 === 0 ? 0x8fd0ae : 0xffc66b).toArray(tints, i * 3));
  const swarm = new BufferGeometry();
  swarm.setAttribute("position", new BufferAttribute(spots, 3));
  swarm.setAttribute("color", new BufferAttribute(tints, 3));
  scene.add(new Points(swarm, new PointsMaterial({ map: light, size: 0.2, vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false })));

  container.append(canvas);

  const aim = { x: 0, y: 0, warm: 0 };
  const now = { x: 0, y: 0, warm: 0 };
  let visible = true;
  let stopped = false;
  let ready = false; // the shaders are made beside the page, which stays quick meanwhile
  let raf = 0;
  let drawn = 0;

  function draw(seconds) {
    if (!ready) return;
    const t = still.matches ? 0 : seconds;
    for (const key of ["x", "y", "warm"]) now[key] += (aim[key] - now[key]) * (still.matches ? 1 : 0.09);
    const sway = Math.sin(t * 0.95) * 0.05 + Math.sin(t * 0.41 + 1) * 0.02;
    lamp.rotation.set(now.x, now.y, sway);
    const flicker = still.matches ? 0 : Math.sin(t * 9.1) * 0.035 + Math.sin(t * 14.7 + 2) * 0.025;
    const burn = 1 + flicker + now.warm * 0.28;
    flame.scale.set(1 + now.warm * 0.12, burn, 1 + now.warm * 0.12);
    flame.rotation.z = -sway * 2.2;
    fire.intensity = 14 * burn;
    near.material.opacity = 0.62 * burn;
    halo.material.opacity = 0.42 * burn;
    flies.forEach((fly, i) => {
      const rise = (fly.y + t * fly.speed) % 4.4;
      spots[i * 3] = fly.x + Math.sin(t * 0.6 + fly.phase) * 0.18;
      spots[i * 3 + 1] = rise - 2.2;
      spots[i * 3 + 2] = fly.z;
    });
    swarm.attributes.position.needsUpdate = true;
    renderer.render(scene, camera);
  }

  function tick(time) {
    raf = 0;
    if (stopped || !visible || document.hidden) return;
    if (time - drawn >= FRAME_MS - 4) {
      drawn = time;
      draw(time / 1000);
    }
    if (!still.matches) raf = requestAnimationFrame(tick);
  }
  const wake = () => {
    if (!raf && ready && !stopped && visible && !document.hidden) raf = requestAnimationFrame(tick);
  };

  function resize() {
    const { width, height } = container.getBoundingClientRect();
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    paintDusk(dusk, Math.round(width * 1.5), Math.round(height * 1.5));
    scene.background?.dispose();
    scene.background = Object.assign(new CanvasTexture(dusk), { colorSpace: SRGBColorSpace });
    draw(performance.now() / 1000);
  }

  const sizes = new ResizeObserver(resize);
  sizes.observe(container);
  const sight = new IntersectionObserver(([entry]) => {
    visible = Boolean(entry?.isIntersecting);
    wake();
  });
  sight.observe(container);
  const lean = (event) => {
    if (event.pointerType === "touch" || still.matches) return;
    const box = container.getBoundingClientRect();
    aim.y = ((event.clientX - box.left) / Math.max(1, box.width) - 0.5) * 0.9;
    aim.x = ((event.clientY - box.top) / Math.max(1, box.height) - 0.5) * 0.24;
  };
  const rest = () => Object.assign(aim, { x: 0, y: 0 });
  const brighten = () => (aim.warm = 1);
  const dim = () => (aim.warm = 0);
  const changed = () => (still.matches ? draw(0) : wake());
  container.addEventListener("pointermove", lean, { passive: true });
  container.addEventListener("pointerleave", rest);
  for (const kind of ["pointerenter", "focus"]) trigger?.addEventListener(kind, brighten);
  for (const kind of ["pointerleave", "blur"]) trigger?.addEventListener(kind, dim);
  document.addEventListener("visibilitychange", wake);
  still.addEventListener("change", changed);
  resize();
  renderer.compileAsync(scene, camera).then(() => {
    if (stopped) return;
    ready = true;
    draw(performance.now() / 1000);
    container.dataset.rendered = "true";
    wake();
  }, () => {}); // the drawn lantern stays

  return {
    destroy() {
      stopped = true;
      cancelAnimationFrame(raf);
      sizes.disconnect();
      sight.disconnect();
      container.removeEventListener("pointermove", lean);
      container.removeEventListener("pointerleave", rest);
      for (const kind of ["pointerenter", "focus"]) trigger?.removeEventListener(kind, brighten);
      for (const kind of ["pointerleave", "blur"]) trigger?.removeEventListener(kind, dim);
      document.removeEventListener("visibilitychange", wake);
      still.removeEventListener("change", changed);
      renderer.dispose();
      canvas.remove();
      delete container.dataset.rendered;
    },
  };
}
