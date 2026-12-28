/**
 * Clay: what the companions and the small street are made of. Shapes are pressed and rolled here, and the fingerprints,
 * the soft colour in the shade and the evening sky that lights both scenes are painted here too.
 */

import {
  BoxGeometry, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, EquirectangularReflectionMapping,
  Float32BufferAttribute, Group, Matrix4, Mesh, MeshStandardMaterial, RepeatWrapping, SphereGeometry, SRGBColorSpace,
  TubeGeometry, Vector3,
} from "/vendor/three/three.js";

export function hash(x, y, z) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483629);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
/** Smooth noise between -1 and 1. */
export function noise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const s = (v) => v * v * (3 - 2 * v), u = s(x - xi), v = s(y - yi), w = s(z - zi);
  const mix = (a, b, t) => a + (b - a) * t;
  const row = (dy, dz) => mix(hash(xi, yi + dy, zi + dz), hash(xi + 1, yi + dy, zi + dz), u);
  return mix(mix(row(0, 0), row(1, 0), v), mix(row(0, 1), row(1, 1), v), w) * 2 - 1;
}
export const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Fingerprints, thumb dents and grain as a height picture that repeats without a seam. */
export function clayHeights() {
  const SIZE = 512, heights = new Float32Array(SIZE * SIZE).fill(0.5);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) heights[y * SIZE + x] += (hash(x, y, 7) - 0.5) * 0.05;
  for (let i = 0; i < 9; i++) {
    const cx = hash(i, 1, 3) * SIZE, cy = hash(i, 2, 3) * SIZE, turn = hash(i, 3, 3) * 6.28, r = 38 + hash(i, 4, 3) * 26, depth = 0.1 + hash(i, 5, 3) * 0.16;
    const c = Math.cos(turn), s = Math.sin(turn);
    for (let dy = -r | 0; dy <= r; dy++) for (let dx = -r | 0; dx <= r; dx++) {
      const u = (dx * c + dy * s) / r, v = ((dy * c - dx * s) / r) * 0.72, d = Math.hypot(u, v / 0.72);
      if (d >= 1) continue;
      // Ridges of a finger: loops around a point a little off the middle, bent by noise.
      const ring = Math.hypot(u * 1.15, v + 0.22) * r * 0.86 + noise(u * 2.2 + i, v * 2.2, 5) * 5;
      const at = (((cy + dy) | 0) + SIZE) % SIZE * SIZE + (((cx + dx) | 0) + SIZE) % SIZE;
      const fade = 1 - smooth(0.45, 1, d);
      heights[at] += (Math.sin(ring * 1.05) * depth - 0.12) * fade;
    }
  }
  const canvas = Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE }), ink = canvas.getContext("2d"), image = ink.createImageData(SIZE, SIZE);
  heights.forEach((h, i) => {
    const v = Math.max(0, Math.min(255, h * 255));
    image.data.set([v, v, v, 255], i * 4);
  });
  ink.putImageData(image, 0, 0);
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

/** One dusk sky, painted: the light on every companion and the picture in its eyes. */
export function duskSky(dark = false) {
  const canvas = Object.assign(document.createElement("canvas"), { width: 256, height: 128 }), ink = canvas.getContext("2d");
  const fade = ink.createLinearGradient(0, 0, 0, 128);
  const stops = dark
    ? [[0, "#1c2b30"], [0.36, "#4b6f70"], [0.47, "#c79a68"], [0.51, "#7d5138"], [0.56, "#2b2522"], [1, "#1d1a18"]]
    : [[0, "#a9c3c2"], [0.34, "#dfe6da"], [0.46, "#ffe2b4"], [0.51, "#f0b588"], [0.57, "#b59a80"], [1, "#a98d74"]];
  for (const [at, color] of stops) fade.addColorStop(at, color);
  ink.fillStyle = fade;
  ink.fillRect(0, 0, 256, 128);
  // The sun, low on one side, and a soft window of light above
  for (const [x, y, r, color, alpha] of [[70, 52, 46, "255, 226, 170", dark ? 0.7 : 0.95], [96, 22, 30, "255, 250, 238", dark ? 0.3 : 0.9]]) {
    const sun = ink.createRadialGradient(x, y, 0, x, y, r);
    sun.addColorStop(0, `rgba(${color}, ${alpha})`);
    sun.addColorStop(1, `rgba(${color}, 0)`);
    ink.fillStyle = sun;
    ink.fillRect(0, 0, 256, 128);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.mapping = EquirectangularReflectionMapping;
  return texture;
}

/**
 * Matt clay. The fingerprints are read from three sides, so no part needs unwrapping. Two small tricks make it look
 * soft: where light turns into shade the colour warms, as in anything light can enter, and thin parts (ears) let some
 * of the low sun through.
 */
export function clayMaterial(shared) {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 clay;\nvarying vec3 vSpot;\nvarying vec3 vFacing;\nvarying float vThin;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSpot = position + clay.x * vec3(1.7, 2.3, 3.1);\nvFacing = normal;\nvThin = clay.y;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
uniform sampler2D heights;
uniform vec3 sunView;
uniform vec3 rimTint;
uniform vec3 rimView;
uniform float bump;
uniform float prints;
varying vec3 vSpot;
varying vec3 vFacing;
varying float vThin;
float clayHeight(vec3 weight) {
  vec3 p = vSpot * prints;
  return texture2D(heights, p.yz).r * weight.x + texture2D(heights, p.xz).r * weight.y + texture2D(heights, p.xy).r * weight.z;
}
vec3 pressed(vec3 n, float h, float strength) {
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1);
  vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2) * strength;
  return normalize(abs(det) * n - grad);
}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
vec3 side = pow(abs(normalize(vFacing)), vec3(4.0));
side /= side.x + side.y + side.z;
float clayH = clayHeight(side);
// Where the surface turns away the prints would only shimmer: they fade there.
normal = pressed(normal, clayH, bump * smoothstep(0.12, 0.75, dot(normal, normalize(vViewPosition))));
diffuseColor.rgb *= 0.95 + clayH * 0.1;`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
float toSun = dot(normal, sunView), edge = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
float turning = smoothstep(-0.55, 0.05, toSun) * (1.0 - smoothstep(0.05, 0.6, toSun));
totalEmissiveRadiance += diffuseColor.rgb * vec3(0.17, 0.07, 0.035) * turning;
totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.36, 0.16) * vThin * (0.35 + 0.65 * edge);
totalEmissiveRadiance += rimTint * (diffuseColor.rgb * 0.7 + 0.12) * pow(edge, 2.6) * smoothstep(-0.25, 0.85, dot(normal, rimView));`);
  };
  return material;
}

/** Averages the normals of points that lie on each other, so that no seam shows. */
export function softNormals(geometry) {
  geometry.computeVertexNormals();
  const place = geometry.attributes.position, normal = geometry.attributes.normal, same = new Map();
  for (let i = 0; i < place.count; i++) {
    const key = `${Math.round(place.getX(i) * 5000)},${Math.round(place.getY(i) * 5000)},${Math.round(place.getZ(i) * 5000)}`;
    const list = same.get(key);
    if (list) list.push(i);
    else same.set(key, [i]);
  }
  for (const list of same.values()) {
    if (list.length < 2) continue;
    let x = 0, y = 0, z = 0;
    for (const i of list) x += normal.getX(i), y += normal.getY(i), z += normal.getZ(i);
    const l = Math.hypot(x, y, z) || 1;
    for (const i of list) normal.setXYZ(i, x / l, y / l, z / l);
  }
}

let made = 0; // a different piece of the fingerprints for each part
/** The next number; a figure starts again at 0, so that it always looks alike. */
export const nextSeed = () => (made += 1);
export const resetSeeds = () => (made = 0);
/** Makes a shape look worked by hand: soft dents, then new normals. `shape(p)` changes a point first. */
export function knead(geometry, { shape = null, dent = 0.014, grain = 2.6 } = {}) {
  const place = geometry.attributes.position, p = new Vector3(), seed = nextSeed();
  if (shape) for (let i = 0; i < place.count; i++) {
    p.fromBufferAttribute(place, i);
    shape(p);
    place.setXYZ(i, p.x, p.y, p.z);
  }
  softNormals(geometry);
  const normal = geometry.attributes.normal;
  if (dent) {
    for (let i = 0; i < place.count; i++) {
      p.fromBufferAttribute(place, i);
      const d = dent * (noise(p.x * grain + seed * 3.1, p.y * grain, p.z * grain) + 0.45 * noise(p.x * grain * 2.7, p.y * grain * 2.7 + seed, p.z * grain * 2.7));
      place.setXYZ(i, p.x + normal.getX(i) * d, p.y + normal.getY(i) * d, p.z + normal.getZ(i) * d);
    }
    softNormals(geometry);
  }
  geometry.userData.seed = seed;
  geometry.deleteAttribute("uv");
  return geometry;
}
export const blob = (x, y, z, options = {}) => {
  const fine = options.fine ?? 1, geometry = new SphereGeometry(1, Math.round(52 * fine), Math.round(38 * fine));
  geometry.scale(x, y, z);
  return knead(geometry, options);
};
/** A rolled sausage along some points; `thick(t)` is its radius from 0 to 1 along it. Both ends are round. */
export function roll(points, thick, { steps = 48, around = 20, ...options } = {}) {
  const curve = new CatmullRomCurve3(points.map(([x, y, z]) => new Vector3(x, y, z))), geometry = new TubeGeometry(curve, steps, 1, around);
  const place = geometry.attributes.position, p = new Vector3(), length = curve.getLength(), straight = new Vector3();
  for (let i = 0; i <= steps; i++) {
    const t = 0.35 * (i / steps) + 0.65 * (0.5 - 0.5 * Math.cos((Math.PI * i) / steps)), middle = curve.getPointAt(t), r = thick(t), from = Math.min(t, 1 - t) * length;
    const round = from < r ? Math.sqrt(Math.max(0, 1 - (1 - from / r) ** 2)) : 1;
    for (let j = 0; j <= around; j++) {
      const k = i * (around + 1) + j;
      p.fromBufferAttribute(place, k).sub(curve.getPointAt(i / steps, straight)).multiplyScalar(r * round).add(middle);
      place.setXYZ(k, p.x, p.y, p.z);
    }
  }
  return knead(geometry, { dent: 0.007, ...options });
}

/** A box with soft edges, as if cut from clay and rubbed round. */
export function slab(w, h, d, r = 0.05, options = {}) {
  const geometry = new BoxGeometry(1, 1, 1, 7, 7, 7), place = geometry.attributes.position, n = new Vector3(), k = Math.min(r, w / 2, h / 2, d / 2);
  for (let i = 0; i < place.count; i++) {
    n.fromBufferAttribute(place, i);
    const sx = Math.sign(n.x), sy = Math.sign(n.y), sz = Math.sign(n.z);
    n.normalize();
    place.setXYZ(i, sx * (w / 2 - k) + n.x * k, sy * (h / 2 - k) + n.y * k, sz * (d / 2 - k) + n.z * k);
  }
  return knead(geometry, { dent: 0.006, ...options });
}

/** Collects parts that never move into one shape, with their colour in each point. */
export function gather() {
  const position = [], normal = [], color = [], clay = [], index = [], p = new Vector3(), n = new Vector3(), tint = new Color(), matrix = new Matrix4(), place = new Group();
  return {
    /** `low`: how dark the foot of the part is, where it stands on something. */
    put(geometry, paintWith, { at = [0, 0, 0], turn = [0, 0, 0], size = 1, low = 0.22, thin = 0, shift = 0.05 } = {}) {
      place.position.set(...at);
      place.rotation.set(...turn);
      place.scale.setScalar(size);
      place.updateMatrix();
      matrix.copy(place.matrix);
      geometry.computeBoundingBox();
      const from = position.length / 3, { attributes: a, boundingBox: box } = geometry, base = new Color(paintWith), tall = box.max.y - box.min.y || 1, seed = geometry.userData.seed ?? 1;
      for (let i = 0; i < a.position.count; i++) {
        p.fromBufferAttribute(a.position, i);
        const up = (p.y - box.min.y) / tall, shade = 1 - low * (1 - smooth(0, 0.42, up));
        p.applyMatrix4(matrix);
        n.fromBufferAttribute(a.normal, i).transformDirection(matrix);
        const w = 1 + noise(p.x * 2.4 + seed, p.y * 2.4, p.z * 2.4) * shift;
        tint.copy(base).multiplyScalar(w);
        position.push(p.x, p.y, p.z);
        normal.push(n.x, n.y, n.z);
        color.push(tint.r * (0.35 + 0.65 * shade), tint.g * shade, tint.b * shade);
        clay.push(seed * 0.37, thin);
      }
      for (const i of geometry.index.array) index.push(from + i);
      geometry.dispose();
    },
    mesh(material) {
      const all = new BufferGeometry();
      for (const [name, list, size] of [["position", position, 3], ["normal", normal, 3], ["color", color, 3], ["clay", clay, 2]]) all.setAttribute(name, new Float32BufferAttribute(list, size));
      all.setIndex(index);
      return new Mesh(all, material);
    },
  };
}
