/**
 * The 3D glass V: four twisting glass ribbons (sound in blue, movement in coral, route in clear
 * glass, and a coral accent) built with three.js, lit by a studio environment, growing in on load
 * and tilting toward the cursor. It draws only while it moves and stands still otherwise, so it
 * costs nothing while people read or scroll.
 *
 * `mountV(container, { anchors })` replaces the flat <img> inside `container` with a WebGL canvas and
 * returns a controller, or null when WebGL is unavailable (the image then stays). `anchors` pins
 * page elements to points on the ribbons: each frame the point is projected to the screen and the
 * element is moved there, so labels and icons stay on the ribbons as the V turns.
 *
 * Rendering pauses when the V is off screen or the tab is hidden. With prefers-reduced-motion the
 * V is drawn once, complete and still.
 */

import {
  BufferGeometry, CatmullRomCurve3, Color, DirectionalLight, DoubleSide, Float32BufferAttribute, FrontSide,
  Group, HemisphereLight, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, NeutralToneMapping,
  PMREMGenerator, PerspectiveCamera, PointLight, RoomEnvironment, SRGBColorSpace, Scene, Vector3,
  WebGLRenderer,
} from "/vendor/three/three.js";
import { stillness } from "../ui/graphics.js";

// Centre lines in the 680 x 640 art space of web/img/v-glass.svg, with depth (z) for the weave.
const RIBBONS = [
  { name: "pink", width: 0.3, twists: 0.7, phase: 0.4, delay: 0.35, color: 0xf2c679, glass: 0.35, points: [[132, 338, -0.5], [196, 300, -0.3], [262, 318, 0.2], [322, 392, 0.45]] },
  { name: "blue", width: 0.64, twists: 1.3, phase: 0.2, delay: 0, color: 0x3b8568, glass: 0.18, points: [[176, 96, 0.35], [122, 92, 0.6], [96, 140, 0.5], [132, 214, 0.2], [204, 318, 0], [258, 430, 0.1], [302, 546, 0]] },
  { name: "clear", width: 0.44, twists: 1.7, phase: 0.9, delay: 0.25, color: 0xfff6e5, glass: 1, points: [[184, 236, 0.6], [262, 268, 0.3], [300, 352, -0.2], [298, 432, -0.35], [334, 478, 0], [392, 404, 0.3], [452, 300, 0.2], [540, 252, -0.1], [590, 262, -0.2]] },
  { name: "coral", width: 0.62, twists: 1.2, phase: -0.4, delay: 0.12, color: 0xdf8857, glass: 0.2, points: [[302, 546, 0], [360, 438, -0.1], [418, 330, -0.2], [470, 236, -0.1], [520, 160, 0.1], [572, 112, 0.4], [618, 126, 0.5], [614, 184, 0.3], [566, 190, 0.1]] },
];
const SCALE = 112;
const THICKNESS = 0.15;
const SAMPLES = 320;

const toWorld = ([x, y, z]) => new Vector3((x - 352) / SCALE, -(y - 324) / SCALE, z * 1.15);

/** A twisting band with a thin rectangular cross-section along a curve. */
function ribbonGeometry(curve, width, twists, phase) {
  const positions = [];
  const index = [];
  const zAxis = new Vector3(0, 0, 1);
  const tangent = new Vector3();
  const side = new Vector3();
  const up = new Vector3();
  for (let i = 0; i <= SAMPLES; i++) {
    const t = i / SAMPLES;
    const p = curve.getPointAt(t);
    curve.getTangentAt(t, tangent).normalize();
    side.crossVectors(tangent, zAxis).normalize();
    up.crossVectors(side, tangent).normalize();
    const angle = phase + twists * Math.PI * t;
    // Rotate the cross-section about the tangent; taper the ends slightly.
    const taper = Math.min(1, t * 14, (1 - t) * 14) * 0.85 + 0.15;
    const w = (width / 2) * taper;
    const a = side.clone().multiplyScalar(Math.cos(angle)).addScaledVector(up, Math.sin(angle));
    const b = up.clone().multiplyScalar(Math.cos(angle)).addScaledVector(side, -Math.sin(angle));
    for (const [sw, sh] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
      const v = p.clone().addScaledVector(a, sw * w).addScaledVector(b, (sh * THICKNESS) / 2);
      positions.push(v.x, v.y, v.z);
    }
    if (i > 0) {
      const o = (i - 1) * 4;
      const n = i * 4;
      for (let k = 0; k < 4; k++) {
        const k2 = (k + 1) % 4;
        index.push(o + k, n + k, n + k2, o + k, n + k2, o + k2);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

function material(ribbon, rich = true) {
  if (!rich) return lightMaterial(ribbon);
  if (ribbon.glass >= 1) {
    // Clear glass: pearly and iridescent, so it reads on a light page with nothing to refract.
    return new MeshPhysicalMaterial({
      color: 0xe6edff,
      metalness: 0.15,
      roughness: 0.04,
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      iridescence: 1,
      iridescenceIOR: 1.35,
      iridescenceThicknessMinimum: 180,
      iridescenceThicknessMaximum: 620,
      sheen: 0.6,
      sheenColor: new Color(0xc9d8ff),
      envMapIntensity: 1.8,
      transparent: true,
      opacity: 0.62,
      side: DoubleSide,
      depthWrite: false,
    });
  }
  // Coloured glass: deep colour, strong clear coat and a little translucency.
  return new MeshPhysicalMaterial({
    color: ribbon.color,
    metalness: 0.05,
    roughness: 0.08,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    iridescence: 0.2,
    iridescenceIOR: 1.3,
    sheen: 0.35,
    sheenColor: new Color(0xffffff),
    envMapIntensity: 1.1,
    side: DoubleSide,
  });
}

/** The same look with far less shading work: a clear coat on a standard surface, no iridescence or
 * sheen, and the clear ribbon as plain tinted glass. */
function lightMaterial(ribbon) {
  const clear = ribbon.glass >= 1;
  return new MeshStandardMaterial({
    color: clear ? 0xdde6ff : ribbon.color,
    metalness: clear ? 0.25 : 0.08,
    roughness: clear ? 0.06 : 0.14,
    envMapIntensity: clear ? 1.7 : 1.25,
    transparent: clear,
    opacity: clear ? 0.6 : 1,
    side: clear ? DoubleSide : FrontSide,
    depthWrite: !clear,
  });
}

const easeOut = (t) => 1 - Math.pow(1 - Math.min(Math.max(t, 0), 1), 4);

export function mountV(container, { anchors = [], cursor = true, scale = 1, idleSpin = false } = {}) {
  const img = container.querySelector('img[src$="v-glass.svg"]');
  let renderer;
  try {
    // Anti-aliasing only below 1.5x pixel density, where edges would show steps; above it the
    // extra samples cost a laptop GPU about a third of the frame for no visible gain.
    renderer = new WebGLRenderer({ antialias: (devicePixelRatio || 1) < 1.5, alpha: true, powerPreference: "high-performance" });
  } catch {
    return null;
  }
  renderer.debug.checkShaderErrors = false; // asking for them stops the page until the chip answers
  const reduce = stillness().matches;
  // Measured on an Intel UHD laptop GPU (9 Dec 2026, WebGL timer queries): the rich glass costs
  // 12-15 ms of GPU time per frame at 560 x 520 and 26 ms at 1.5x density, more than a 60 fps
  // frame. So the V draws only while it moves (the entrance, then easing toward the cursor) and
  // stands still otherwise; it never draws more than 60 times a second; and when frames still run
  // late it steps down to a lighter glass, then fewer pixels, then 30 per second.
  let ratio = Math.min(devicePixelRatio || 1, 1.5);
  let maxFps = 60;
  let rich = true;
  renderer.setPixelRatio(ratio);
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.outputColorSpace = SRGBColorSpace;
  const canvas = renderer.domElement;
  canvas.className = "v3d";
  canvas.setAttribute("aria-hidden", "true");

  const scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.add(new HemisphereLight(0xfff4df, 0x2f6a52, 1.35));
  const key = new DirectionalLight(0xfff6e5, 1.65);
  key.position.set(-3, 4, 6);
  scene.add(key);
  const rimBlue = new PointLight(0x7ec4a4, 18, 20);
  rimBlue.position.set(-4, -1, 3);
  scene.add(rimBlue);
  const rimCoral = new PointLight(0xe8b86d, 18, 20);
  rimCoral.position.set(4, 2, 3);
  scene.add(rimCoral);

  const camera = new PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 0, 11.2 / scale);
  const group = new Group();
  scene.add(group);
  const meshes = {};
  for (const ribbon of RIBBONS) {
    const curve = new CatmullRomCurve3(ribbon.points.map(toWorld), false, "centripetal");
    const geometry = ribbonGeometry(curve, ribbon.width, ribbon.twists, ribbon.phase);
    const mesh = new Mesh(geometry, material(ribbon, true));
    mesh.userData = { curve, total: geometry.index.count, delay: ribbon.delay, ribbon };
    if (!reduce) geometry.setDrawRange(0, 0);
    group.add(mesh);
    meshes[ribbon.name] = mesh;
  }

  // Swap the flat image for the canvas.
  if (img) img.replaceWith(canvas);
  else container.prepend(canvas);

  // Layout read once per resize, not every frame (reading it while moving labels forces layout).
  const box = { width: 0, height: 0, left: 0, top: 0 };
  let ready = false; // set once the drawing loop below exists
  function resize() {
    const { width, height } = container.getBoundingClientRect();
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const c = canvas.getBoundingClientRect();
    const b = container.getBoundingClientRect();
    Object.assign(box, { width: c.width, height: c.height, left: c.left - b.left, top: c.top - b.top });
    if (ready) loop(); // redraw at the new size
  }
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  // Cursor: tilt toward the pointer, eased.
  const target = { x: 0, y: 0 };
  const current = { x: 0, y: 0 };
  const onPointer = (event) => {
    target.y = (event.clientX / innerWidth - 0.5) * 0.75;
    target.x = (event.clientY / innerHeight - 0.5) * 0.4;
    if (ready) loop();
  };
  if (cursor && !reduce && matchMedia("(hover: hover) and (pointer: fine)").matches) addEventListener("pointermove", onPointer, { passive: true });

  // Anchors: elements pinned to points along a ribbon.
  const point = new Vector3();
  function placeAnchors() {
    if (!anchors.length) return;
    const { width, height, left: offsetX, top: offsetY } = box;
    for (const anchor of anchors) {
      const mesh = meshes[anchor.ribbon];
      if (!mesh) continue;
      point.copy(mesh.userData.curve.getPointAt(anchor.at)).applyMatrix4(mesh.matrixWorld).project(camera);
      const x = offsetX + (point.x * 0.5 + 0.5) * width;
      const y = offsetY + (-point.y * 0.5 + 0.5) * height;
      anchor.onMove?.(x, y);
      if (anchor.el) anchor.el.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
    }
  }

  let visible = true;
  let running = false;
  let stopped = false;
  let start = null;
  const io = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) loop();
  });
  io.observe(container);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) loop();
  });

  function frame(now) {
    if (start === null) start = now;
    const t = (now - start) / 1000;
    for (const mesh of Object.values(meshes)) {
      const grow = reduce ? 1 : easeOut((t - mesh.userData.delay) / 1.6);
      const count = Math.floor((mesh.userData.total / 6) * grow) * 6;
      mesh.geometry.setDrawRange(0, count);
    }
    current.x += (target.x - current.x) * 0.08;
    current.y += (target.y - current.y) * 0.08;
    const entrance = reduce ? 0 : (1 - easeOut(t / 1.8)) * -0.7;
    const spin = idleSpin && !reduce ? t * 0.38 : 0;
    const sway = !reduce && !idleSpin ? Math.sin(t * 0.55) * 0.04 : 0;
    group.rotation.set(current.x, current.y + entrance + spin + sway, 0);
    group.updateMatrixWorld(true);
    renderer.render(scene, camera);
    placeAnchors();
    // Settled: the entrance is over and the tilt has caught up with the cursor.
    const entered = reduce || t > 2.1;
    if (idleSpin && !reduce) return false;
    return entered && Math.abs(target.x - current.x) + Math.abs(target.y - current.y) < 0.0008;
  }

  // Count late frames over windows of 20; more than 3 late steps quality down one notch.
  let late = 0;
  let counted = 0;
  function watch(gap) {
    if (gap > (1000 / maxFps) * 1.8) late += 1;
    counted += 1;
    if (counted < 20) return;
    if (late > 3) stepDown();
    late = 0;
    counted = 0;
  }
  function stepDown() {
    if (rich) {
      rich = false;
      for (const mesh of Object.values(meshes)) {
        mesh.material.dispose();
        mesh.material = material(mesh.userData.ribbon, false);
      }
    } else if (ratio > 1) {
      ratio = 1;
      renderer.setPixelRatio(ratio);
      resize();
    } else if (ratio > 0.75) {
      ratio = 0.75;
      renderer.setPixelRatio(ratio);
      resize();
    } else maxFps = 30;
  }

  function loop() {
    if (running) return;
    running = true;
    let drawn = 0;
    const tick = (now) => {
      if (stopped || !visible || document.hidden) {
        running = false;
        return;
      }
      if (now - drawn < 1000 / maxFps - 4) { // the 4 ms slack lands on whole screen refreshes
        requestAnimationFrame(tick);
        return;
      }
      if (drawn) watch(now - drawn);
      drawn = now;
      if (frame(now)) {
        running = false; // still until the cursor moves or the size changes
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  ready = true;
  loop();

  return {
    canvas,
    destroy() {
      stopped = true;
      io.disconnect();
      observer.disconnect();
      removeEventListener("pointermove", onPointer);
      renderer.dispose();
    },
  };
}
