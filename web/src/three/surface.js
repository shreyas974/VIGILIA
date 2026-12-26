/**
 * The materials of the street. One program draws walls, road, wood and steel: colour and small bumps come
 * from the pictures, the light from what Blender calculated, highlights and reflections from here.
 *
 * light: "wall" reads it from the light picture, "small" from the corners of the mesh.
 */
import { DoubleSide, FrontSide, ShaderMaterial } from "/vendor/three/three.js";
import { LIGHT_GLSL, FILM_GLSL, OUTPUT_GLSL } from "./light.js";
import { STREET } from "./street-assets.js";

const S = STREET.scale;
/** How rough a surface without a picture is, how much rain it soaks up, how strong its bumps are. */
const KIND = {
  asphalt: { ground: 1, wet: 1.0, bump: 1.25 }, pavers: { ground: 1, wet: 0.8, bump: 1.0 }, granite: { ground: 1, wet: 0.8, bump: 0.8 }, concrete: { ground: 1, wet: 0.55, bump: 0.8 }, soil: { ground: 1, wet: 0.7, bump: 1.0 },
  plaster: { bump: 0.8 }, bark: { bump: 1.2 }, shutter: { bump: 1.0, gloss: 1 }, steel_green: { bump: 0.7, gloss: 1 }, steel_black: { bump: 0.7, gloss: 1 }, steel_grey: { bump: 0.7, gloss: 1 }, teak: { bump: 0.9, gloss: 1 }, cloth: { bump: 0.6 },
  wire: { plain: 1, rough: 0.6, wire: 1 }, paint: { plain: 1, gloss: 1, rough: 0.3 }, glass: { plain: 1, gloss: 1, rough: 0.07 }, sign: { picture: 1, gloss: 1, rough: 0.35 },
};

const VERTEX = /* glsl */ `
attribute vec2 uv1;
attribute vec4 color, _light_a, _light_b;
uniform float uRepeat, uOn[5];
varying vec3 vAt, vN;
varying vec4 vTint;
varying vec2 vUv, vOn;
#ifdef WALL
varying vec2 vPlace;
#else
varying vec4 vA, vB;
#endif
#ifdef LEAF
uniform float uTime, uBreeze;
uniform vec2 uWind;
#endif
#ifdef WIRE
uniform float uPixel; // how wide one pixel is, one metre away
varying float vThin;
#endif
float share(float at, float a, float b, float c, vec3 on) {
  vec3 w = exp(-0.22 * abs(vec3(a, b, c) - at)) + 1e-5;
  return dot(w, on) / (w.x + w.y + w.z);
}
void main() {
  vec4 at = modelMatrix * vec4(position, 1.0);
#ifdef LEAF
  float free = smoothstep(0.35, 5.0, at.y) * (0.25 + 0.5 * uBreeze);
  float turn = uTime * 1.1 + at.x * 0.45 + at.z * 0.3;
  at.xz += uWind * free * 0.1 * (sin(turn) + 0.4 * sin(turn * 2.7 + at.y));
  at.y += free * 0.045 * sin(uTime * 2.3 + at.x * 2.1 + at.z * 1.7) * step(0.3, at.y);
#endif
#ifdef WIRE
  // a cable is thinner than a pixel: it is drawn a pixel wide and as faint as it really is
  float wide = max(0.0075, 0.6 * uPixel * distance(cameraPosition, at.xyz));
  at.xyz += normal * (wide - 0.0075);
  vThin = 0.0075 / wide;
#endif
  vAt = at.xyz;
  vN = normal;
  vUv = uv * uRepeat;
  vTint = color;
  vOn = vec2(share(-at.z, 5.0, 32.0, 59.0, vec3(uOn[0], uOn[2], uOn[4])), share(-at.z, 18.5, 45.5, 999.0, vec3(uOn[1], uOn[3], 0.0)));
#ifdef WALL
  vPlace = uv1;
#else
  vA = _light_a;
  vB = _light_b;
#endif
  gl_Position = projectionMatrix * viewMatrix * at;
}`;

/** The reflection of everything around, from a picture taken in the middle of the street. */
export const AROUND_GLSL = /* glsl */ `
uniform samplerCube uAround;
uniform vec3 uAroundAt;
uniform float uAroundOn;
vec3 around(vec3 at, vec3 way, float rough) {
  vec3 low = vec3(-7.4, -0.5, -80.0), high = vec3(7.4, 14.0, 13.0);
  vec3 p = clamp(at, low + 0.05, high - 0.05);
  vec3 t = max((high - p) / way, (low - p) / way);
  vec3 hit = p + way * min(min(t.x, t.y), t.z);
  return mix(skyAt(way) * 0.5, textureLod(uAround, hit - uAroundAt, 1.0 + rough * 5.5).rgb, uAroundOn);
}`;

const FRAGMENT = /* glsl */ `
#define PI 3.14159265
varying vec3 vAt, vN;
varying vec4 vTint;
varying vec2 vUv, vOn;
#ifdef WALL
varying vec2 vPlace;
uniform sampler2D uLightA, uLightB;
#else
varying vec4 vA, vB;
#endif
#ifdef PICTURED
uniform sampler2D uColour;
#endif
#ifdef BUMP
uniform sampler2D uDetail;
#endif
${LIGHT_GLSL}
${FILM_GLSL}
#ifndef PLAIN
${AROUND_GLSL}
#endif
#ifdef MIRROR
uniform sampler2D uMirror;
uniform mat4 uMirrorWay;
uniform float uMirrorOn;
#endif
#ifdef WIRE
varying float vThin;
#endif

// How much more or less a small bump gets of a light than the flat face does.
float bend(vec3 n, vec3 flat0, vec3 way) {
  return clamp((max(dot(n, way), 0.0) + 0.14) / (max(dot(flat0, way), 0.0) + 0.14), 0.0, 2.2);
}
#ifdef GLOSS
// The highlight of one street lamp; the calculated light says whether the lamp can be seen from here.
float shine(vec3 n, vec3 flat0, vec3 eye, vec3 to, float a, float lit) {
  float d2 = dot(to, to);
  vec3 way = to * inversesqrt(d2);
  float power = 101.0 * max(way.y, 0.0) / d2;
  float open = clamp(lit / max(power * max(dot(flat0, way), 0.0), 0.004), 0.0, 1.0);
  vec3 h = normalize(way + eye);
  float nl = max(dot(n, way), 0.0), nv = max(dot(n, eye), 0.03), nh = max(dot(n, h), 0.0), vh = max(dot(eye, h), 0.0);
  float a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0, k = a * 0.5;
  float f = 0.04 + 0.96 * pow(1.0 - vh, 5.0);
  return power * open * nl * f * a2 / (d * d) * 0.25 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k));
}
#endif
#ifdef GROUND
float drop(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
// Rings where the rain falls into standing water.
vec2 rings(vec2 p) {
  vec2 sum = vec2(0.0);
  for (int i = 0; i < 2; i++) {
    vec2 q = p * (3.1 + float(i) * 1.7) + float(i) * 7.3, cell = floor(q), at = fract(q) - 0.5;
    float seed = drop(cell + float(i) * 31.0), t = fract(uTime * (0.9 + 0.5 * seed) + seed * 7.0);
    vec2 off = at - 0.55 * (vec2(drop(cell + 3.1), drop(cell + 5.7)) - 0.5);
    float r = length(off), wave = sin((r - t * 0.42) * 62.0) * smoothstep(0.06, 0.0, abs(r - t * 0.42)) * (1.0 - t);
    sum += off / max(r, 0.01) * wave;
  }
  return sum;
}
#endif

void main() {
  vec3 flat0 = normalize(gl_FrontFacing ? vN : -vN), n = flat0;
  vec3 eye = cameraPosition - vAt;
  float far = length(eye);
  eye /= far;
#ifdef WALL
  vec4 a = texture2D(uLightA, vPlace), b = texture2D(uLightB, vPlace);
#else
  vec4 a = vA, b = vB;
#endif
  a *= a * vec4(${S.sky.toFixed(3)}, ${S.lamps0.toFixed(3)}, ${S.lamps1.toFixed(3)}, ${S.sun.toFixed(3)});
  vec3 house = b.rgb * b.rgb * ${S.house.toFixed(3)} * uHouse;
  float dirt = b.a;
  vec3 colour = vTint.rgb * vTint.rgb * (vTint.a * vTint.a * 64.0);
  float rough = ROUGH;
#ifdef PICTURED
  colour *= texture2D(uColour, vUv).rgb;
#endif
#if defined(BUMP) && !defined(PLAIN)
  vec3 detail = texture2D(uDetail, vUv).rgb;
  rough = detail.b;
  vec2 m = (detail.rg * 2.0 - 1.0) * vec2(BUMP, -BUMP);
  vec3 q0 = dFdx(vAt), q1 = dFdy(vAt);
  vec2 s0 = dFdx(vUv), s1 = dFdy(vUv);
  vec3 q1p = cross(q1, flat0), q0p = cross(flat0, q0);
  vec3 tx = q1p * s0.x + q0p * s1.x, ty = q1p * s0.y + q0p * s1.y;
  float most = max(dot(tx, tx), dot(ty, ty));
  float unit = most == 0.0 ? 0.0 : inversesqrt(most);
  n = normalize(tx * (m.x * unit) + ty * (m.y * unit) + flat0);
#endif

  float pool = 0.0, wall = 1.0;
#ifdef GROUND
  float level = smoothstep(0.80, 0.97, flat0.y);
  wall = 1.0 - level;
#ifdef WALL
  pool = smoothstep(uPools, uPools + 0.03, dirt * 0.45 + 0.30) * level;
#endif
  float damp = level * GROUND * uWet;
  colour *= mix(vec3(1.0), vec3(0.42, 0.42, 0.44), damp);
  rough = mix(rough * (1.0 - 0.58 * damp), 0.02, pool);
  colour *= 1.0 - 0.45 * pool;
#ifndef PLAIN
  vec3 water = flat0;
  if (uRain > 0.01 && far < 16.0) water.xz += rings(vAt.xz) * 0.16 * uRain * (1.0 - far / 16.0);
  n = normalize(mix(n, water, max(pool, damp * 0.25)));
#endif
#endif
#ifdef WALL
  colour = mix(colour, colour * vec3(0.30, 0.27, 0.22), dirt * wall);
  colour = mix(colour, vec3(0.030, 0.040, 0.014), 0.55 * dirt * wall * smoothstep(0.8, 0.1, vAt.y));
#endif

  vec3 to0 = vec3(uLamp[0].xy, -(5.0 + 27.0 * clamp(floor((-vAt.z - 5.0) / 27.0 + 0.5), 0.0, 2.0))) - vAt;
  vec3 to1 = vec3(uLamp[0].xy, -(18.5 + 27.0 * clamp(floor((-vAt.z - 18.5) / 27.0 + 0.5), 0.0, 1.0))) - vAt;
  vec2 lit = a.yz * vOn;
  vec3 sky = mix(uSkyLow, uSkyHigh, flat0.y * 0.5 + 0.5) * a.x;
#ifdef PLAIN
  vec3 light = sky + uLampTint * (lit.x + lit.y) + house + uSunTint * a.w;
  vec3 c = colour * light;
#else
  float up = (n.y + 1.3) / (flat0.y + 1.3);
  vec3 light = sky * up + house * mix(1.0, up, 0.6);
  light += uLampTint * (lit.x * bend(n, flat0, normalize(to0)) + lit.y * bend(n, flat0, normalize(to1)));
  light += uSunTint * a.w * bend(n, flat0, uSunWay);
  vec3 c = colour * light;
#ifdef GLOSS
  float nv = max(dot(n, eye), 0.0), sharp = max(rough * rough, 0.0025) + 0.012;
  // wires and edges narrower than a pixel would sparkle: they count as rough (Kaplanyan et al. 2016)
  vec3 turn0 = dFdx(flat0), turn1 = dFdy(flat0);
  sharp = sqrt(sharp * sharp + min(0.45, dot(turn0, turn0) + dot(turn1, turn1)));
  float edge = (0.04 + 0.96 * pow(1.0 - nv, 5.0)) * mix(1.0, 0.3, rough) * mix(1.0, 0.25, step(0.75, rough));
  vec3 way = reflect(-eye, n);
  float lampShine = shine(n, flat0, eye, to0, sharp, a.y) * vOn.x + shine(n, flat0, eye, to1, sharp, a.z) * vOn.y;
  vec3 seen = around(vAt, normalize(vec3(way.x, abs(way.y) * 0.98 + 0.02, way.z)), rough) * min(1.0, a.x * 2.0 + 0.25);
#ifdef MIRROR
  vec4 q = uMirrorWay * vec4(vAt.x, 0.05, vAt.z, 1.0);
  vec2 place = q.xy / q.w + (n.xz - flat0.xz) * vec2(0.05, 0.10) * min(1.0, 6.0 / far);
  // a wet road draws lights out into long streaks: six samples along the way to the eye, shifted from pixel to pixel
  float blur = clamp((rough - 0.02) * 6.5, 0.0, 4.5), tall = (0.003 + 0.075 * rough) * smoothstep(0.02, 0.1, rough);
  float shift = grainAt(gl_FragCoord.xy);
  vec3 image = vec3(0.0);
  float all = 0.0;
  for (int i = 0; i < 6; i++) {
    float s = (float(i) - 2.5 + shift) / 3.0, w = exp(-1.6 * s * s);
    image += min(textureLod(uMirror, place + vec2(0.0, s * tall), blur).rgb, vec3(14.0)) * w;
    all += w;
  }
  image /= all;
  seen = mix(seen, image, uMirrorOn * level);
  lampShine *= mix(1.0, smoothstep(0.02, 0.2, rough), uMirrorOn * level);
#endif
  c += seen * edge + uLampTint * lampShine;
  float sunShine = pow(max(dot(way, uSunWay), 0.0), 2.0 / (sharp * sharp + 0.0005) * 0.5 + 1.0) * (1.0 - rough);
  c += uSunTint * a.w * sunShine * edge * 6.0;
#endif
#endif
  gl_FragColor = vec4(through(c, vAt), 1.0);
#ifdef WIRE
  gl_FragColor.a = vThin;
#endif
  ${OUTPUT_GLSL}
}`;

const GLOW = /* glsl */ `
varying vec3 vAt, vN;
varying vec4 vTint;
varying vec2 vUv, vOn;
varying vec4 vA, vB;
uniform sampler2D uColour;
${LIGHT_GLSL}
${FILM_GLSL}
void main() {
  vec3 colour = vTint.rgb * vTint.rgb * (vTint.a * vTint.a * 64.0) * texture2D(uColour, vUv).rgb;
#ifdef HEAD
  float at = -vAt.z, on = 0.0;
  for (int i = 0; i < 5; i++) if (abs(at + uLamp[i].z) < 4.0) on = uOn[i];
  colour *= on;
  colour += vec3(0.35) * uSkyHigh;
#else
  colour *= uHouse;
#endif
  gl_FragColor = vec4(through(colour, vAt), 1.0);
  ${OUTPUT_GLSL}
}`;

const LEAF = /* glsl */ `
varying vec3 vAt, vN;
varying vec4 vTint;
varying vec2 vUv, vOn;
varying vec4 vA, vB;
uniform sampler2D uColour;
${LIGHT_GLSL}
${FILM_GLSL}
void main() {
  vec4 leaf = texture2D(uColour, vUv);
  float sharp = max(fwidth(leaf.a), 0.0001);
#ifdef SOFT_EDGE
  leaf.a = clamp((leaf.a - 0.42) / sharp + 0.5, 0.0, 1.0);
  if (leaf.a < 0.02) discard;
#else
  if (leaf.a < 0.42) discard;
  leaf.a = 1.0;
#endif
  vec4 a = vA * vA * vec4(${S.sky.toFixed(3)}, ${S.lamps0.toFixed(3)}, ${S.lamps1.toFixed(3)}, ${S.sun.toFixed(3)});
  vec3 colour = leaf.rgb * vTint.rgb * vTint.rgb * (vTint.a * vTint.a * 64.0);
  vec3 n = normalize(vN), eye = normalize(cameraPosition - vAt);
  if (dot(n, eye) < 0.0) n = -n;
  vec3 lamp = uLampTint * (a.y * vOn.x + a.z * vOn.y);
  vec3 light = mix(uSkyLow, uSkyHigh, 0.6) * a.x + lamp + vB.rgb * vB.rgb * ${S.house.toFixed(3)} * uHouse + uSunTint * a.w;
  // light that comes through the leaf is greener and brighter against the light
  vec3 c = colour * light * 0.72 + colour * vec3(1.35, 1.5, 0.45) * light * 0.4;
  float edge = 0.04 + 0.5 * pow(1.0 - abs(dot(n, eye)), 4.0);
  c += light * edge * 0.10 * (0.4 + uWet * 0.6);
  gl_FragColor = vec4(through(c, vAt), leaf.a);
  ${OUTPUT_GLSL}
}`;

/**
 * Makes materials that share the uniforms of the light.
 * @param settings of the graphics level: { direct, mirror, haze } · slots the shared pictures { uLightA, … }
 */
export function createSurfaces(light, slots, { direct = true, mirror = false, haze = 5 } = {}) {
  const made = [];
  const base = { ...(direct ? { DIRECT: 1 } : {}), HAZE_LAMPS: haze };
  function make(fragment, defines, own, options = {}) {
    const material = new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: fragment, defines, uniforms: { ...light.uniforms, ...slots, ...own }, toneMapped: false, ...options });
    made.push(material);
    return material;
  }
  /** One piece of the mesh: { kind, surface, repeat } and its own picture slots. Returns { full, plain }. */
  function piece({ kind, surface, repeat }, own) {
    const uRepeat = { value: repeat }, uniforms = { uRepeat, ...own };
    if (kind === "glow" || kind === "head") {
      const defines = kind === "head" ? { HEAD: 1 } : {};
      return { full: make(GLOW, { ...base, ...defines }, uniforms, { side: FrontSide }), plain: make(GLOW, { ...defines, PLAIN: 1 }, uniforms, { side: DoubleSide }) };
    }
    if (kind === "leaf") {
      return { full: make(LEAF, { ...base, LEAF: 1, ...(direct ? { SOFT_EDGE: 1 } : { SOFT_EDGE: 1 }) }, uniforms, { side: DoubleSide, alphaToCoverage: true }), plain: make(LEAF, { LEAF: 1, PLAIN: 1 }, uniforms, { side: DoubleSide }) };
    }
    const k = KIND[surface], defines = { ROUGH: (k.rough ?? 0.8).toFixed(2) };
    if (kind === "wall") defines.WALL = 1;
    if (!k.plain) defines.PICTURED = 1;
    if (k.bump) defines.BUMP = k.bump.toFixed(2);
    if (k.ground) defines.GROUND = k.wet.toFixed(2);
    if (k.wire) defines.WIRE = 1;
    const gloss = k.gloss || k.ground ? { GLOSS: 1 } : {};
    // two sides: a few thin things (curtain rails, awnings) are seen from behind
    return {
      full: make(FRAGMENT, { ...base, ...defines, ...gloss, ...(mirror && k.ground && kind === "wall" ? { MIRROR: 1 } : {}) }, uniforms, { side: kind === "wall" ? FrontSide : DoubleSide, transparent: Boolean(k.wire), depthWrite: !k.wire }),
      plain: make(FRAGMENT, { ...defines, PLAIN: 1 }, uniforms, { side: DoubleSide }),
    };
  }
  return {
    piece,
    dispose() {
      for (const material of made) material.dispose();
    },
  };
}
