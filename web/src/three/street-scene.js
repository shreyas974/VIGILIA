import {
  ACESFilmicToneMapping, AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture,
  CatmullRomCurve3, CylinderGeometry, DirectionalLight, DoubleSide, ExtrudeGeometry, Float32BufferAttribute,
  Group, HemisphereLight, IcosahedronGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  OrthographicCamera, PlaneGeometry, Points, PointsMaterial, RepeatWrapping, RingGeometry, SRGBColorSpace, Scene, Shape, SphereGeometry, Sprite,
  SpriteMaterial, Vector3, WebGLRenderer,
} from "/vendor/three/three.js";
import { stillness } from "../ui/graphics.js";

const FRAME_MS = 1000 / 30;

// Original low-poly Bengaluru-inspired miniature, not a map or indication of danger.
// Upgraded with soft additive lamp glow sprites, floating scene fireflies, slow idle orbit +
// pointer parallax, and luminous walking-path trails between Start / Check in / Arrive stages.

// Everything that makes it look less like plain blocks is painted once on small canvases: grain, shade, dappled
// light and the sky. No real shadows or mirrors are worked out while it moves, so weak graphics keep up.

/** The evening sky: it colours the light and is painted on the window panes as their reflection. */
const SKY = Object.freeze({ high: "#3f7f8c", mid: "#9cc3b8", glow: "#ffcf94", low: "#e58f5a", ground: "#4b6a5c" });

/** The same numbers every time, so that the street always looks alike. */
function sequence(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

function paint(width, height, draw) {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  draw(canvas.getContext("2d"), width, height);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** Fine grain with a few larger, softer patches; it only darkens a colour a little. */
function makeGrain(repeat, fine, patches) {
  const next = sequence(71);
  const texture = paint(128, 128, (g, w, h) => {
    const image = g.createImageData(w, h);
    for (let i = 0; i < image.data.length; i += 4) {
      const v = 255 - next() * fine;
      image.data.set([v, v, v, 255], i);
    }
    g.putImageData(image, 0, 0);
    for (let i = 0; i < 26; i++) {
      const x = next() * w, y = next() * h, r = 8 + next() * 20, patch = g.createRadialGradient(x, y, 0, x, y, r);
      patch.addColorStop(0, `rgba(60, 50, 40, ${patches * next()})`);
      patch.addColorStop(1, "rgba(60, 50, 40, 0)");
      g.fillStyle = patch;
      g.fillRect(0, 0, w, h);
    }
  });
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  return texture;
}

/** Build a soft radial glow texture on an offscreen 2D canvas (no external assets). */
function makeGlowTexture(inner, mid, outer) {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.42, mid);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

export function createStreet(host) {
  if (!host) return null;
  const canvasProbe = document.createElement("canvas");
  const context = canvasProbe.getContext("webgl2", { alpha: true, antialias: true, powerPreference: "low-power" });
  if (!context) return null;
  const reduce = stillness();
  const fine = matchMedia("(pointer: fine)");
  let render;
  try {
    render = new WebGLRenderer({ canvas: canvasProbe, context, alpha: true, antialias: true, powerPreference: "low-power" });
  } catch {
    return null;
  }
  render.debug.checkShaderErrors = false; // asking for them stops the page until the chip answers
  render.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
  render.setClearColor(0, 0);
  render.toneMapping = ACESFilmicToneMapping;
  render.toneMappingExposure = 1.36;

  const scene = new Scene();
  const world = new Group();
  const camera = new OrthographicCamera(-8, 8, 8, -8, 0.1, 90);
  const baseCam = { x: 13.4, y: 11.3, z: 15.5 };
  camera.position.set(baseCam.x, baseCam.y, baseCam.z);
  camera.lookAt(0, -0.1, 0);
  // Warm low sun, teal sky: the grade is in the light itself, not in a filter over the picture.
  scene.add(world, new HemisphereLight(SKY.mid, SKY.ground, 2.1));
  for (const [color, intensity, x, y, z] of [[SKY.glow, 4.1, -4, 9, 5], [SKY.high, 2.2, 4, 6, -7]]) {
    const light = new DirectionalLight(color, intensity);
    light.position.set(x, y, z);
    scene.add(light);
  }

  const sky = paint(64, 32, (g, w, h) => {
    const fade = g.createLinearGradient(0, 0, 0, h);
    for (const [stop, color] of [[0, SKY.high], [0.32, SKY.mid], [0.47, SKY.glow], [0.52, SKY.low], [0.56, SKY.ground], [1, SKY.ground]]) fade.addColorStop(stop, color);
    g.fillStyle = fade;
    g.fillRect(0, 0, w, h);
  });
  const plaster = makeGrain(1, 24, 0.06), earth = makeGrain(0.4, 34, 0.12), asphalt = makeGrain(1, 64, 0.12);
  // How each material takes light: plaster and leaves scatter it, the road is dry, metal and glass shine.
  const KINDS = {
    wall: { roughness: 0.9, map: plaster },
    ground: { roughness: 1, map: earth },
    road: { roughness: 0.97, map: asphalt },
    leaf: { roughness: 0.78 },
    metal: { roughness: 0.38, metalness: 0.25 },
  };
  const surfaces = new Map();
  const matte = (c, kind = "wall") => {
    const key = `${kind}${c}`;
    if (!surfaces.has(key)) surfaces.set(key, new MeshStandardMaterial({ color: c, ...KINDS[kind] }));
    return surfaces.get(key);
  };
  const glass = new MeshStandardMaterial({ map: sky, emissive: 0xffffff, emissiveMap: sky, emissiveIntensity: 0.55, roughness: 0.12 });
  const cube = new BoxGeometry(1, 1, 1);
  const trunk = new CylinderGeometry(0.1, 0.16, 1, 6);
  const leaf = new IcosahedronGeometry(1, 1);
  const bulb = new SphereGeometry(1, 16, 12);
  const lit = new MeshStandardMaterial({ color: 0xffd27a, emissive: 0xffb347, emissiveIntensity: 1.4, roughness: 0.25 });
  const ivory = new MeshStandardMaterial({ color: 0xfff0c8, emissive: 0xffd17a, emissiveIntensity: 1.6, roughness: 0.2 });

  const lampGlowTex = makeGlowTexture("rgba(255, 232, 166, 0.9)", "rgba(244, 184, 92, 0.34)", "rgba(244, 184, 92, 0)");
  const sparkTex = makeGlowTexture("rgba(255, 240, 195, 1)", "rgba(232, 184, 109, 0.48)", "rgba(232, 184, 109, 0)");

  function makeGlowSprite(tex, scale, opacity) {
    const mat = new SpriteMaterial({ map: tex, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false });
    const s = new Sprite(mat);
    s.scale.set(scale, scale, 1);
    return s;
  }

  function mesh(geo, mat, x, y, z, sx = 1, sy = 1, sz = 1) {
    const m = new Mesh(geo, mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    world.add(m);
    return m;
  }
  const box = (x, y, z, w, h, d, c) => mesh(cube, typeof c === "number" ? matte(c) : c, x, y, z, w, h, d);

  const pathPoints = [[-5.8, 2.85], [-3.6, 2.85], [-2.3, 1.9], [-0.5, 1.9], [0.5, 0.5], [2.2, 0.5], [3.35, -1.05], [5, -2.7]];
  const route = new CatmullRomCurve3(pathPoints.map(([x, z]) => new Vector3(x, 0.035, z)));
  const pave = route.getSpacedPoints(82);

  function ribbon(width, color, y) {
    const p = [];
    const uv = [];
    const tri = [];
    for (let i = 0; i < pave.length; i++) {
      const q = pave[i];
      const t = new Vector3().subVectors(pave[Math.min(i + 1, pave.length - 1)], pave[Math.max(i - 1, 0)]).normalize();
      for (const sign of [-1, 1]) {
        p.push(q.x + sign * t.z * width, y, q.z - sign * t.x * width);
        uv.push(i / 9, (sign * width) / 1.4);
      }
      if (i) {
        const k = i * 2;
        tri.push(k - 2, k - 1, k, k - 1, k + 1, k);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(p, 3));
    g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
    g.setIndex(tri);
    g.computeVertexNormals();
    const m = matte(color, "road").clone();
    m.side = DoubleSide;
    return mesh(g, m, 0, 0, 0);
  }

  function base(w, d, r, h, y, color) {
    const x = -w / 2;
    const z = -d / 2;
    const s = new Shape();
    s.moveTo(x + r, z);
    s.lineTo(x + w - r, z);
    s.quadraticCurveTo(x + w, z, x + w, z + r);
    s.lineTo(x + w, z + d - r);
    s.quadraticCurveTo(x + w, z + d, x + w - r, z + d);
    s.lineTo(x + r, z + d);
    s.quadraticCurveTo(x, z + d, x, z + d - r);
    s.lineTo(x, z + r);
    s.quadraticCurveTo(x, z, x + r, z);
    mesh(
      new ExtrudeGeometry(s, { depth: h, bevelEnabled: true, bevelSize: 0.09, bevelThickness: 0.07, bevelSegments: 2, curveSegments: 5 }),
      matte(color, "ground"),
      0,
      y,
      0,
    ).rotation.x = -Math.PI / 2;
  }

  base(12.4, 8.4, 0.66, 0.38, -0.95, 0x273e36);
  base(12.2, 8.2, 0.6, 0.12, -0.5, 0x99704f);
  base(12, 8, 0.55, 0.28, -0.36, 0x466c52);
  ribbon(0.81, 0x989384, 0.01);
  ribbon(0.68, 0x4a524b, 0.023);

  // Route marker studs + additive trail glow sprites along the walking path
  const routeLights = [];
  for (let i = 2; i < 80; i += 4) {
    const p = pave[i];
    const u = i / 82;
    const stud = mesh(bulb, lit.clone(), p.x, 0.06, p.z, 0.075, 0.024, 0.075);
    const glow = makeGlowSprite(sparkTex, 0.55, 0.12);
    glow.position.set(p.x, 0.16, p.z);
    world.add(glow);
    routeLights.push({ u, stud, glow, boost: 0 });
  }

  const solids = []; // what stands on the ground, for the painted shade: { x, z, w, d, h, tree }
  function house(x, z, w, d, h, c, accent) {
    solids.push({ x, z, w: w + 0.3, d: d + 0.3, h });
    box(x, 0.04, z, w + 0.42, 0.12, d + 0.38, 0xc19161);
    box(x, h / 2, z, w, h, d, c);
    box(x, h, z, w + 0.14, 0.13, d + 0.15, accent);
    box(x - 0.15, h + 0.27, z - 0.07, w * 0.63, 0.48, d * 0.61, c);
    box(x - 0.15, h + 0.52, z - 0.07, w * 0.75, 0.11, d * 0.73, accent);
    box(x + 0.12, 0.43, z + d / 2 + 0.018, 0.28, 0.85, 0.055, 0x382d26);
    for (const at of [-0.3, 0.3]) {
      box(x + at * w, h * 0.68, z + d / 2 + 0.03, 0.31, 0.33, 0.055, 0x66482f);
      box(x + at * w, h * 0.68, z + d / 2 + 0.063, 0.22, 0.24, 0.02, at < 0 ? ivory : glass);
      box(x + w / 2 + 0.02, h * 0.61, z + at * d, 0.048, 0.31, 0.24, lit);
    }
    box(x + 0.12, 1.04, z + d / 2 + 0.18, w * 0.68, 0.07, 0.4, accent);
    box(x + 0.12, 0.08, z + d / 2 + 0.25, w * 0.75, 0.1, 0.45, 0x9e805f);
  }
  house(-4.25, -1.3, 2.12, 1.63, 1.7, 0xb36e53, 0x715849);
  house(-1.65, -2.7, 1.78, 1.36, 1.39, 0xd4ad82, 0x745f45);
  house(1.04, -2.43, 2.0, 1.47, 2.04, 0xc19164, 0x645a4d);
  house(4.62, -3.05, 1.72, 1.32, 1.56, 0x809979, 0x3a6250);
  house(4.43, 2.24, 1.55, 1.48, 1.22, 0xd6a886, 0x715341);

  const greens = [0x568060, 0x739773, 0x3c6c5a, 0x91a276];
  const leafy = (c) => matte(c, "leaf");
  for (const [x, z, h, i] of [[-5.1, -2.9, 2, 1], [-2.8, -3.4, 1.45, 0], [0.0, -3.5, 1.55, 1], [2.74, -3.32, 1.87, 3], [5.42, -0.5, 2, 1], [3.3, 3.3, 1.58, 3], [1.1, 3.2, 1.44, 1], [-5.1, 1, 1.65, 2], [-3.7, 3.5, 1.1, 0], [-1.7, 0.0, 1.23, 2], [4.9, 3.38, 1.28, 0]]) {
    solids.push({ x, z, w: h * 0.8, d: h * 0.8, h: h * 0.7, tree: true });
    mesh(trunk, matte(0x7e5945), x, h * 0.38, z, 1, h * 0.76, 1);
    const foliage = mesh(leaf, leafy(greens[i]), x, h * 0.9, z, 0.42 * h, 0.43 * h, 0.42 * h);
    foliage.rotation.set(0.3, i * 0.8, 0.12);
    mesh(leaf, leafy(greens[(i + 1) % 4]), x + h * 0.23, h * 0.75, z - 0.14, 0.25 * h, 0.25 * h, 0.26 * h);
  }

  // Streetlamps with soft additive bloom sprites
  const lampHalos = [];
  for (const [x, z] of [[-4.55, 2.04], [-2.0, 2.65], [0.1, 1.9], [1.6, -0.25], [3.25, -0.2], [5.27, -2.14]]) {
    solids.push({ x, z, w: 0.3, d: 0.3, h: 0.2 });
    mesh(trunk, matte(0x2f514b, "metal"), x, 0.65, z, 0.37, 1.28, 0.37);
    mesh(bulb, ivory, x, 1.26, z, 0.108, 0.128, 0.108);
    box(x, 1.4, z, 0.24, 0.06, 0.24, matte(0x744a32, "metal"));
    const halo = makeGlowSprite(lampGlowTex, 1.85, 0.68);
    halo.position.set(x, 1.26, z);
    world.add(halo);
    lampHalos.push({ sprite: halo, phase: x * 0.7 + z * 0.5 });
  }

  // Shade where things meet the ground, shadows away from the sun, light through the leaves and the pools under
  // the lamps: all in one painted sheet that lies over ground and road.
  const PX = 64, dapple = sequence(23);
  const sheet = paint(12 * PX, 8 * PX, (g) => {
    const px = (x) => (x + 6) * PX, pz = (z) => (z + 4) * PX;
    const spot = (x, z, rx, rz, color, alpha) => {
      g.save();
      g.translate(px(x), pz(z));
      g.scale(rx * PX, rz * PX);
      const fade = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      fade.addColorStop(0, `rgba(${color}, ${alpha})`);
      fade.addColorStop(0.55, `rgba(${color}, ${alpha * 0.6})`);
      fade.addColorStop(1, `rgba(${color}, 0)`);
      g.fillStyle = fade;
      g.fillRect(-1, -1, 2, 2);
      g.restore();
    };
    const DARK = "16, 32, 34", SUN = "255, 214, 140";
    for (const { x, z, w, d, h, tree } of solids) {
      spot(x, z, w * 0.82, d * 0.82, DARK, tree ? 0.34 : 0.55); // where it stands
      const far = h * 0.34;
      for (let i = 1; i <= 3; i++) spot(x + (far * i) / 3, z - (far * i) / 3, w * 0.66, d * 0.66, DARK, tree ? 0.15 : 0.17);
      if (tree) for (let i = 0; i < 9; i++) spot(x + far * 0.7 + (dapple() - 0.5) * w * 1.1, z - far * 0.7 + (dapple() - 0.5) * d * 1.1, 0.05 + dapple() * 0.07, 0.04 + dapple() * 0.05, SUN, 0.5);
    }
    for (const { sprite } of lampHalos) spot(sprite.position.x, sprite.position.z, 0.95, 0.85, SUN, 0.34);
  });
  const shade = new Mesh(new PlaneGeometry(12, 8), new MeshBasicMaterial({ map: sheet, transparent: true, depthWrite: false }));
  shade.rotation.x = -Math.PI / 2;
  shade.position.y = 0.034;
  world.add(shade);

  // A few leaves on the wind
  const LEAVES = 9;
  const leafGeo = new BufferGeometry();
  leafGeo.setAttribute("position", new BufferAttribute(new Float32Array(LEAVES * 3), 3));
  const leafTex = paint(32, 32, (g) => {
    g.fillStyle = "#b5a24a";
    g.translate(16, 16);
    g.rotate(0.7);
    g.beginPath();
    g.ellipse(0, 0, 13, 5.5, 0, 0, Math.PI * 2);
    g.fill();
  });
  const leaves = new Points(leafGeo, new PointsMaterial({ size: 7, map: leafTex, transparent: true, opacity: 0.85, depthWrite: false, sizeAttenuation: false }));
  leaves.frustumCulled = false;
  world.add(leaves);
  function drift(t) {
    const place = leafGeo.getAttribute("position");
    for (let i = 0; i < LEAVES; i++) {
      const fall = (t * 0.055 + i / LEAVES) % 1, tree = [-5.1, -2.8, 0, 2.74, 5.2][i % 5];
      place.setXYZ(i, tree + fall * 2.2 + Math.sin(t * 0.9 + i * 2) * 0.22, 1.9 * (1 - fall) + 0.06, (i % 3) * 1.5 - 2.6 + Math.cos(t * 0.7 + i) * 0.3);
    }
    place.needsUpdate = true;
  }
  drift(0);

  // Floating scene fireflies (warm additive points inside the miniature)
  const FIREFLY_COUNT = 36;
  const ffPositions = new Float32Array(FIREFLY_COUNT * 3);
  const ffBase = [];
  for (let i = 0; i < FIREFLY_COUNT; i++) {
    const bx = (Math.random() - 0.5) * 10.6;
    const by = 0.55 + Math.random() * 2.4;
    const bz = (Math.random() - 0.5) * 6.8;
    ffBase.push({ x: bx, y: by, z: bz, phase: Math.random() * Math.PI * 2, spd: 0.45 + Math.random() * 0.7 });
    ffPositions[i * 3] = bx;
    ffPositions[i * 3 + 1] = by;
    ffPositions[i * 3 + 2] = bz;
  }
  const ffGeo = new BufferGeometry();
  ffGeo.setAttribute("position", new BufferAttribute(ffPositions, 3));
  const ffMat = new PointsMaterial({
    size: 0.42,
    map: sparkTex,
    transparent: true,
    opacity: 0.85,
    blending: AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: false,
  });
  const fireflies = new Points(ffGeo, ffMat);
  world.add(fireflies);

  // Walker beacon with warm glow sprite + pulsing rings
  const beacon = new Group();
  world.add(beacon);
  const dot = new Mesh(bulb, ivory);
  dot.position.y = 0.46;
  dot.scale.setScalar(0.115);
  beacon.add(dot);
  const beaconGlow = makeGlowSprite(lampGlowTex, 1.75, 0.82);
  beaconGlow.position.y = 0.46;
  beacon.add(beaconGlow);
  const pin = new Mesh(new CylinderGeometry(0.06, 0.125, 0.36, 12), matte(0xd4aa5b, "metal"));
  pin.position.y = 0.19;
  beacon.add(pin);
  const halos = [];
  for (const radius of [0.32, 0.56, 0.83]) {
    const ring = new Mesh(
      new RingGeometry(radius - 0.021, radius, 38),
      new MeshBasicMaterial({ color: 0xffd28b, side: DoubleSide, transparent: true, opacity: 0.66 - radius / 2, depthWrite: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.078;
    beacon.add(ring);
    halos.push(ring);
  }

  // Luminous stage-transition trail head
  let trailFrom = 0.18;
  let trailTo = 0.18;
  let trailProgress = 1;

  let raf = 0;
  let shown = true;
  let lost = false;
  let frame = false;
  let at = 0.18;
  let target = 0.18;
  let x = 0;
  let y = 0;
  let tx = 0;
  let ty = 0;
  let lastFrameMs = 0;

  const canvas = render.domElement;
  canvas.setAttribute("aria-hidden", "true");

  let ready = false; // the shaders are made beside the page, which stays quick meanwhile
  function rafDraw() {
    if (ready && !raf && !document.hidden && shown && !lost) raf = requestAnimationFrame(draw);
  }

  function draw(now = performance.now()) {
    raf = 0;
    if (document.hidden || !shown || lost) return;
    if (lastFrameMs && now - lastFrameMs < FRAME_MS - 4) return rafDraw();
    const dt = lastFrameMs ? Math.min(48, now - lastFrameMs) / 1000 : 0.016;
    lastFrameMs = now;
    const t = now * 0.001;
    const reduced = reduce.matches;

    const blend = reduced ? 1 : 0.22;
    at += (target - at) * blend;
    x += (tx - x) * blend;
    y += (ty - y) * blend;

    // Gentle idle orbit + camera parallax (off under reduced motion)
    const idleOrbit = reduced ? 0 : Math.sin(t * 0.24) * 0.075;
    const idleBob = reduced ? 0 : Math.sin(t * 0.5) * 0.018;
    world.rotation.set(x + idleBob, y + idleOrbit, 0);
    camera.position.set(baseCam.x + y * 2.2, baseCam.y - x * 1.6, baseCam.z);
    camera.lookAt(0, -0.1, 0);

    const p = route.getPointAt(Math.max(0, Math.min(1, at)));
    beacon.position.set(p.x, 0.028, p.z);

    // Subtle lamp glow breathe & beacon ring pulse
    for (const lh of lampHalos) {
      const pulse = reduced ? 1 : 0.92 + Math.sin(t * 1.5 + lh.phase) * 0.1;
      lh.sprite.scale.setScalar(1.85 * pulse);
      lh.sprite.material.opacity = 0.62 * pulse;
    }
    for (let i = 0; i < halos.length; i++) {
      const s = reduced ? 1 : 0.94 + Math.sin(t * 2.2 - i * 0.9) * 0.1;
      halos[i].scale.setScalar(s);
    }

    // Walking-path light trail progress when changing stages
    if (trailProgress < 1) {
      trailProgress = reduced ? 1 : Math.min(1, trailProgress + dt * 1.15);
    }
    const low = Math.min(trailFrom, trailTo);
    const high = Math.max(trailFrom, trailTo);
    const trailHead = trailFrom + (trailTo - trailFrom) * trailProgress;
    for (const rl of routeLights) {
      const inRange = rl.u >= low - 0.03 && rl.u <= high + 0.03;
      const nearBeacon = Math.max(0, 1 - Math.abs(rl.u - at) * 5.2);
      const nearHead = trailProgress < 1 && inRange ? Math.max(0, 1 - Math.abs(rl.u - trailHead) * 6.5) : 0;
      const walked = rl.u <= at + 0.02 ? 0.32 : 0.1;
      const energy = Math.min(1, walked + nearBeacon * 0.65 + nearHead * 0.9);
      rl.glow.material.opacity = 0.08 + energy * 0.72;
      rl.glow.scale.setScalar(0.45 + energy * 0.75);
      rl.stud.material.emissiveIntensity = 0.7 + energy * 1.8;
    }

    // Drift 3D fireflies and leaves gently
    if (!reduced) {
      drift(t);
      const posAttr = ffGeo.getAttribute("position");
      for (let i = 0; i < FIREFLY_COUNT; i++) {
        const b = ffBase[i];
        posAttr.setXYZ(
          i,
          b.x + Math.sin(t * b.spd + b.phase) * 0.32,
          b.y + Math.cos(t * (b.spd * 0.8) + b.phase) * 0.22,
          b.z + Math.cos(t * (b.spd * 0.65) + b.phase) * 0.28,
        );
      }
      posAttr.needsUpdate = true;
      ffMat.opacity = 0.72 + Math.sin(t * 1.4) * 0.18;
    }

    render.render(scene, camera);
    if (!frame) {
      frame = true;
      host.dataset.rendered = "true";
    }
    // Under reduced motion, stop once settled; otherwise animate softly while visible
    const moving = Math.abs(target - at) + Math.abs(tx - x) + Math.abs(ty - y) > 0.0012 || trailProgress < 1;
    if (!reduced || moving) rafDraw();
  }

  function size() {
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (w < 1 || h < 1) return;
    const a = w / h;
    const span = Math.max(5.35, 7.8 / a);
    camera.left = -span * a;
    camera.right = span * a;
    camera.top = span;
    camera.bottom = -span;
    camera.updateProjectionMatrix();
    render.setSize(w, h, false);
    rafDraw();
  }

  function pointer(e) {
    if (reduce.matches || !fine.matches) return;
    const b = host.getBoundingClientRect();
    tx = ((e.clientY - b.top) / b.height - 0.5) * 0.11;
    ty = ((e.clientX - b.left) / b.width - 0.5) * 0.22;
    rafDraw();
  }
  function rest() {
    tx = 0;
    ty = 0;
    rafDraw();
  }
  const visibility = () => {
    if (!document.hidden) {
      lastFrameMs = 0;
      rafDraw();
    }
  };
  const lostContext = (e) => {
    e.preventDefault();
    lost = true;
    frame = false;
    delete host.dataset.rendered;
  };
  const restoreContext = () => {
    lost = false;
    size();
  };

  host.append(canvas);
  const ro = new ResizeObserver(size);
  ro.observe(host);
  render.compileAsync(scene, camera).then(() => {
    ready = true;
    rafDraw();
  }, () => {}); // the picture stays
  const io = new IntersectionObserver(([e]) => {
    shown = Boolean(e?.isIntersecting);
    if (shown) {
      lastFrameMs = 0;
      rafDraw();
    }
  });
  io.observe(host);
  host.addEventListener("pointermove", pointer, { passive: true });
  host.addEventListener("pointerleave", rest);
  document.addEventListener("visibilitychange", visibility);
  reduce.addEventListener("change", rest);
  canvas.addEventListener("webglcontextlost", lostContext);
  canvas.addEventListener("webglcontextrestored", restoreContext);
  size();

  return {
    step(name) {
      const next = { depart: 0.18, check: 0.52, arrive: 0.91 }[name] ?? 0.18;
      trailFrom = at;
      trailTo = next;
      trailProgress = 0;
      target = next;
      rafDraw();
    },
  };
}
