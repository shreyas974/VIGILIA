/**
 * The street in the browser: the mesh from Blender with its calculated light, the leaves, the metro, the
 * sky and the rain. Pages never touch it directly: world.js does.
 */
import {
  BackSide, BufferAttribute, BufferGeometry, CubeCamera, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, NoColorSpace, ShaderMaterial, SphereGeometry, Vector2, Vector3, WebGLCubeRenderTarget, WebGLRenderTarget,
} from "/vendor/three/three.js";
import { FILM_GLSL, LIGHT_GLSL, OUTPUT_GLSL } from "./light.js";
import { createPass } from "./finish.js";
import { fetchFile, readModel } from "./loader.js";
import { loadPicture, weigh } from "./pictures.js";
import { groundShade } from "./shade.js";
import { STREET } from "./street-assets.js";
import { createSurfaces } from "./surface.js";

const LIGHT = ["light-sky", "light-lamps0", "light-lamps1", "light-sun", "light-house", "light-grime"];
const TILED = ["asphalt", "granite", "pavers", "plaster", "concrete", "bark", "shutter", "steel_green", "steel_black", "steel_grey", "teak", "cloth", "soil"];
/** Seen close and at a flat angle: these get the sharper filter. */
const FLOOR = new Set(["asphalt", "granite", "pavers", "concrete"]);

/** The shape of the road and the footpath, as in scripts/street/street.py: higher in the middle, one hump. */
const ROAD = 3.2, KERB = 3.35, STEP = 0.16, KNOTS = [0, 1.2, 2.2, 2.9, 3.2], HUMP = { at: 25.5, half: 0.9 };
const crown = (x) => 0.075 * (1 - (x / ROAD) ** 1.8);
/** How high the ground is at a place of the scene (the road, the kerb and the footpath; not the ramps). */
export function groundAt(x, z) {
  const a = Math.abs(x);
  if (a >= ROAD) return STEP;
  const i = KNOTS.findIndex((k) => a <= k) || 1, t = (a - KNOTS[i - 1]) / (KNOTS[i] - KNOTS[i - 1]);
  const from = Math.abs(-z - HUMP.at) / HUMP.half, hump = from < 1 ? 0.085 * Math.cos((from * Math.PI) / 2) ** 1.2 : 0;
  return crown(KNOTS[i - 1]) + (crown(KNOTS[i]) - crown(KNOTS[i - 1])) * t + hump;
}
export const FOOTPATH = Object.freeze({ kerb: KERB, height: STEP });

/** Everything the first picture needs, with one progress value from 0 to 1. */
export async function fetchStreet(onProgress) {
  const names = [...LIGHT, "picture", "leaf", ...TILED.flatMap((n) => [`${n}-color`, `${n}-detail`])];
  const total = STREET.mesh.bytes + STREET.way.bytes + weigh(names, false);
  let have = 0;
  const count = (bytes) => onProgress?.(Math.min(1, (have += bytes) / total));
  const jobs = {
    mesh: fetchFile(STREET.mesh, count),
    way: fetchFile(STREET.way, count),
    pictures: Promise.all(names.map(async (name) => [name, await loadPicture(name, picture(name), count)])),
  };
  return { mesh: await jobs.mesh, way: new Uint8Array(await jobs.way), pictures: Object.fromEntries(await jobs.pictures) };
}

/** How a picture is read: does it tile, is it a colour. */
function picture(name, sharp = 4) {
  if (name.startsWith("light-")) return { mips: false };
  const [kind, use] = name.split("-");
  if (!use) return { colour: true, sharp: 2 };
  return { colour: use === "color", repeat: true, sharp: FLOOR.has(kind) ? sharp : 2 };
}

const PACK = /* glsl */ `
varying vec2 vUv;
uniform sampler2D a, b, c, d;
void main() { gl_FragColor = vec4(FOUR); }`;

/** Four grey pictures become one with four numbers, on the graphics card. */
function packLight(renderer, pictures, slots) {
  const size = pictures["light-sky"].image.width;
  const target = () => new WebGLRenderTarget(size, size, { depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter, colorSpace: NoColorSpace });
  const draw = (names, four, slot) => {
    const uniforms = Object.fromEntries(names.map((name, i) => ["abcd"[i], { value: pictures[name] }]));
    const pass = createPass(PACK, uniforms, { defines: { FOUR: four } }), out = target();
    pass.draw(renderer, out);
    pass.dispose();
    slot.target?.dispose();
    slot.target = out;
    slot.value = out.texture;
  };
  draw(LIGHT.slice(0, 4), "texture2D(a, vUv).r, texture2D(b, vUv).r, texture2D(c, vUv).r, texture2D(d, vUv).r", slots.uLightA);
  draw(LIGHT.slice(4), "texture2D(a, vUv).rgb, texture2D(b, vUv).r", slots.uLightB);
  renderer.setRenderTarget(null);
  for (const name of LIGHT) {
    pictures[name].image.close?.();
    pictures[name].dispose();
  }
}

export async function createStreet(scene, files, { light, renderer, settings, direct }) {
  const gltf = await readModel(files.mesh);
  const slots = {
    uLightA: { value: null }, uLightB: { value: null }, uAround: { value: null }, uAroundAt: { value: new Vector3(0, 2.4, -33) }, uAroundOn: { value: 0 },
    uPixel: { value: 0.001 }, ...groundShade(),
  };
  const surfaces = createSurfaces(light, slots, { direct, haze: settings.haze });
  const pictures = files.pictures, colours = {}, details = {}, pieces = [];
  const sharp = Math.min(settings.sharp, renderer.capabilities.getMaxAnisotropy());
  packLight(renderer, pictures, slots);
  for (const name of [...TILED, "picture", "leaf"]) {
    colours[name] = { value: pictures[name === "picture" || name === "leaf" ? name : `${name}-color`] };
    if (pictures[`${name}-detail`]) details[name] = { value: pictures[`${name}-detail`] };
    colours[name].value.anisotropy = FLOOR.has(name) ? sharp : Math.min(sharp, 4);
    if (details[name]) details[name].value.anisotropy = FLOOR.has(name) ? sharp : Math.min(sharp, 4);
  }

  // ---- the mesh
  let train = null;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((node) => {
    if (node.name === "train") train = node;
    if (!node.isMesh) return;
    const { kind, surface } = node.userData;
    const image = kind === "leaf" ? "leaf" : surface === "glow" || surface === "sign" ? "picture" : surface;
    const { full, plain } = surfaces.piece(node.userData, { ...(colours[image] ? { uColour: colours[image] } : {}), ...(details[image] ? { uDetail: details[image] } : {}) });
    node.material.dispose();
    node.material = full;
    node.frustumCulled = false; // each piece runs along the whole street
    node.renderOrder = kind === "leaf" ? 6 : surface === "wire" ? 7 : ["asphalt", "pavers"].includes(surface) ? 4 : 2; // the road last: most of it is hidden
    pieces.push({ mesh: node, full, plain });
  });
  scene.add(gltf.scene);
  const trainX = train.position.x;

  const sky = createSky(light, direct);
  scene.add(sky.mesh);
  const rain = createRain(light, settings.rain, direct);
  scene.add(rain);

  // ---- seen in glass, paint and eyes
  const around = new WebGLCubeRenderTarget(settings.around, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter });
  const six = new CubeCamera(0.3, 500, around);
  six.position.copy(slots.uAroundAt.value);
  six.updateMatrixWorld(true);
  const size = new Vector2();
  let stale = true;

  /** The surroundings as seen from the middle of the street, drawn with the simple materials. */
  function lookAround() {
    for (const p of pieces) p.mesh.material = p.plain;
    sky.plain(true);
    const raining = rain.visible;
    rain.visible = false;
    six.update(renderer, scene);
    rain.visible = raining;
    sky.plain(false);
    for (const p of pieces) p.mesh.material = p.full;
  }

  // ---- how bright it is along the way
  const way = STREET.way, table = files.way, SIDES = 6, VALUES = 7;
  const scale = [STREET.scale.sky, STREET.scale.lamps0, STREET.scale.lamps1, STREET.scale.sun, STREET.scale.house, STREET.scale.house, STREET.scale.house];

  const street = {
    pieces,
    light,
    slots,
    sky,
    /** The hour or the weather has changed: the reflections are drawn again with the next picture. */
    changed() {
      stale = true;
    },
    update(dt, still) {
      light.uniforms.uTime.value += dt;
      const t = light.uniforms.uTime.value;
      // a metro passes now and then
      train.position.x = still ? trainX : trainX + (((t * 17 + 190) % 900) - 190);
      rain.visible = light.uniforms.uRain.value > 0.01;
    },
    /** Before each picture. `others` (the companion, the signs) are not in the reflections. */
    prepare(camera, others = []) {
      slots.uPixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / renderer.getDrawingBufferSize(size).y;
      if (!stale) return;
      stale = false;
      slots.uAroundOn.value = 0;
      for (const o of others) o.visible = false;
      lookAround();
      for (const o of others) o.visible = true;
      slots.uAround.value = around.texture;
      slots.uAroundOn.value = 1;
    },
    /**
     * The light at a place on the way: from its six sides (+x −x +y −y +z −z), and apart from that the
     * nearest lamp of each row and the sun, each with its direction and its strength there.
     */
    lightAt(at, sides, ways, tints) {
      const u = light.uniforms, place = [(at.x - way.x[0]) / way.x[1], (-at.z - way.y[0]) / way.y[1], (at.y - way.z[0]) / way.z[1]];
      const n = [way.x[2], way.y[2], way.z[2]], i0 = place.map((p, k) => Math.max(0, Math.min(n[k] - 2, Math.floor(p)))), f = place.map((p, k) => Math.max(0, Math.min(1, p - i0[k])));
      const on = [0, 1].map((odd) => nearLamps(-at.z, odd, u.uOn.value));
      // sides in Blender's order: +x −x +y −y +z −z → scene: +x −x −z +z +y −y
      const turn = [0, 1, 4, 5, 3, 2], values = [];
      for (let side = 0; side < SIDES; side += 1) {
        const v = [0, 0, 0, 0, 0, 0, 0];
        for (let c = 0; c < 8; c += 1) {
          const [cx, cy, cz] = [c & 1, (c >> 1) & 1, c >> 2], w = (cx ? f[0] : 1 - f[0]) * (cy ? f[1] : 1 - f[1]) * (cz ? f[2] : 1 - f[2]);
          const k = (((i0[2] + cz) * n[1] + i0[1] + cy) * n[0] + i0[0] + cx) * SIDES + turn[side];
          for (let j = 0; j < VALUES; j += 1) v[j] += w * (table[k * VALUES + j] / 255) ** 2 * scale[j];
        }
        values.push(v);
      }
      // the lamps and the sun themselves; what is stored says how much of each is hidden by leaves and walls
      const own = [0, 0, 0], s = u.uSunTint.value, l = u.uLampTint.value;
      for (let row = 0; row < 2; row += 1) {
        const first = row ? 18.5 : 5, k = Math.max(0, Math.min(row ? 1 : 2, Math.round((-at.z - first) / 27))), lamp = u.uLamp.value[k * 2 + row];
        const way = ways[row].copy(lamp).sub(at), d2 = way.lengthSq();
        way.normalize();
        const power = (101 * Math.max(way.y, 0)) / d2, open = Math.min(1, values[2][1 + row] / Math.max(power * way.y, 1e-4));
        own[row] = power * open;
        tints[row].copy(l).multiplyScalar(own[row] * u.uOn.value[k * 2 + row]);
      }
      ways[2].copy(u.uSunWay.value);
      own[2] = Math.min(1, values[2][3] / Math.max(ways[2].y, 1e-3));
      tints[2].copy(s).multiplyScalar(own[2]);
      const h = u.uHouse.value;
      for (let side = 0; side < SIDES; side += 1) {
        const v = values[side], sky2 = side === 2 ? u.uSkyHigh.value : u.uSkyLow.value, turned = (way) => Math.max(0, (side % 2 ? -1 : 1) * way.getComponent(side >> 1));
        const lamps = Math.max(0, v[1] - own[0] * turned(ways[0])) * on[0] + Math.max(0, v[2] - own[1] * turned(ways[1])) * on[1], sun2 = Math.max(0, v[3] - own[2] * turned(ways[2]));
        sides[side].set(sky2.x * v[0] + l.x * lamps + v[4] * h + s.x * sun2, sky2.y * v[0] + l.y * lamps + v[5] * h + s.y * sun2, sky2.z * v[0] + l.z * lamps + v[6] * h + s.z * sun2);
      }
    },
    /** The fine pictures, one after the other so that nothing stutters. */
    async sharpen() {
      const jobs = [...LIGHT, ...["asphalt", "pavers", "plaster", "concrete", "granite", "picture", "leaf", "bark", "soil", "teak", "shutter", "steel_grey", "steel_green", "steel_black", "cloth"].flatMap((n) => (n === "picture" || n === "leaf" ? [n] : [`${n}-color`, `${n}-detail`]))];
      const fine = {};
      for (const name of jobs) {
        const texture = await loadPicture(name, { ...picture(name, sharp), large: true });
        if (street.ended) return texture.dispose();
        if (name.startsWith("light-")) {
          fine[name] = texture;
          if (LIGHT.every((n) => fine[n])) packLight(renderer, fine, slots);
          continue;
        }
        const [kind, use] = name.split("-"), slot = use === "detail" ? details[kind] : colours[kind];
        renderer.initTexture(texture);
        const old = slot.value;
        slot.value = texture;
        old.dispose();
        old.image?.close?.();
        await new Promise((next) => setTimeout(next, 16));
      }
    },
    dispose() {
      street.ended = true;
      surfaces.dispose();
      sky.dispose();
      rain.geometry.dispose();
      rain.material.dispose();
      for (const slot of [...Object.values(colours), ...Object.values(details)]) slot.value.dispose();
      for (const slot of [slots.uLightA, slots.uLightB]) slot.target?.dispose();
      around.dispose();
      for (const p of pieces) p.mesh.geometry.dispose();
    },
  };
  return street;
}

function nearLamps(at, odd, on) {
  let sum = 0, weight = 1e-6;
  for (let i = odd; i < 5; i += 2) {
    const w = Math.exp(-0.22 * Math.abs(STREET.lamps[i][1] - at));
    sum += w * on[i];
    weight += w;
  }
  return sum / weight;
}

/** The sky with slow clouds; at night they carry the light of the city. */
function createSky(light, direct) {
  const make = (plain) => new ShaderMaterial({
    uniforms: light.uniforms,
    side: BackSide,
    depthWrite: false,
    toneMapped: false,
    defines: { ...(plain ? { PLAIN: 1 } : direct ? { DIRECT: 1 } : {}) },
    vertexShader: /* glsl */ `
varying vec3 vWay;
void main() {
  vWay = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww;
}`,
    fragmentShader: /* glsl */ `
varying vec3 vWay;
uniform vec2 uWind;
uniform float uBreeze;
${LIGHT_GLSL}
${FILM_GLSL}
float rnd(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float soft(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rnd(i), rnd(i + vec2(1.0, 0.0)), f.x), mix(rnd(i + vec2(0.0, 1.0)), rnd(i + 1.0), f.x), f.y);
}
void main() {
  vec3 d = normalize(vWay);
  vec3 c = skyAt(d) * mix(0.08, 1.0, smoothstep(-0.03, -0.005, d.y)); // seen through a joint between two stones: earth, not sky
#ifndef PLAIN
  if (d.y > 0.01) {
    vec2 p = d.xz / (d.y + 0.12) * 1.5 + uWind * uTime * 0.006 * (0.4 + uBreeze);
    float n = soft(p) * 0.5 + soft(p * 2.1 + 3.7) * 0.25 + soft(p * 4.3 + 9.1) * 0.125 + soft(p * 8.9 + 1.3) * 0.0625;
    float cover = smoothstep(0.72 - 0.5 * uCloud, 0.95 - 0.35 * uCloud, n / 0.9375 + 0.12) * smoothstep(0.02, 0.22, d.y);
    float lit = soft(p * 2.1 + 3.4 + uSunWay.xz * 0.25);
    vec3 under = mix(uSky[0], uSky[1], 0.35) * (0.85 + 0.35 * lit) + uSunTint * 0.05 * lit;
    c = mix(c, under, cover * 0.7);
  }
  c += lampHaze(cameraPosition, d, 60.0);
#endif
  gl_FragColor = vec4(c, 1.0);
  ${OUTPUT_GLSL}
}`,
  });
  const full = make(false), plain = make(true);
  const mesh = new Mesh(new SphereGeometry(300, 32, 24), full);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return {
    mesh,
    plain(on) {
      mesh.material = on ? plain : full;
    },
    dispose() {
      mesh.geometry.dispose();
      full.dispose();
      plain.dispose();
    },
  };
}

/** Rain around the camera: thin streaks, bright where a lamp lights them. */
function createRain(light, count, direct) {
  const geometry = new BufferGeometry();
  const corners = new Float32Array(count * 12), seeds = new Float32Array(count * 12), index = new Uint32Array(count * 6);
  let seed = 991;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  for (let i = 0; i < count; i += 1) {
    const s = [random(), random(), random()];
    for (let c = 0; c < 4; c += 1) {
      corners.set([c % 2 ? 1 : -1, c < 2 ? 0 : 1, 0], (i * 4 + c) * 3);
      seeds.set(s, (i * 4 + c) * 3);
    }
    index.set([0, 1, 2, 1, 3, 2].map((n) => i * 4 + n), i * 6);
  }
  geometry.setAttribute("position", new BufferAttribute(corners, 3));
  geometry.setAttribute("seed", new BufferAttribute(seeds, 3));
  geometry.setIndex(new BufferAttribute(index, 1));
  const mesh = new Mesh(geometry, new ShaderMaterial({
    uniforms: light.uniforms,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    defines: direct ? { DIRECT: 1 } : {},
    vertexShader: /* glsl */ `
attribute vec3 seed;
uniform float uTime, uRain, uBreeze, uOn[5];
uniform vec2 uWind;
uniform vec3 uLamp[5], uLampTint, uSkyLow;
varying float vFade;
varying vec3 vLit;
void main() {
  vec3 box = vec3(18.0, 11.0, 18.0);
  vec3 fall = vec3(uWind.x * uBreeze * 2.0, -8.5 - seed.x * 2.5, uWind.y * uBreeze * 2.0);
  vec3 p = mod(seed * box + fall * uTime - cameraPosition, box) - box * 0.5 + cameraPosition;
  vec3 along = normalize(fall) * (0.16 + 0.2 * seed.y);
  vec3 toEye = normalize(cameraPosition - p);
  p += along * position.y + normalize(cross(along, toEye)) * 0.0022 * position.x;
  float d = distance(cameraPosition, p), lit = 0.0;
  for (int i = 0; i < 5; i++) {
    vec3 q = uLamp[i] - p;
    lit += uOn[i] * step(0.0, q.y) / (1.0 + dot(q, q) * 0.09);
  }
  vLit = uSkyLow * 1.4 + uLampTint * lit * 1.5;
  vFade = smoothstep(9.0, 6.0, d) * smoothstep(1.3, 3.2, d) * step(seed.z, uRain * 0.8 + 0.2);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
    fragmentShader: /* glsl */ `
varying float vFade;
varying vec3 vLit;
uniform float uExposure;
${FILM_GLSL}
void main() {
  if (vFade < 0.01) discard;
  gl_FragColor = vec4(vLit, vFade * 0.26);
  ${OUTPUT_GLSL}
}`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  mesh.visible = false;
  return mesh;
}
