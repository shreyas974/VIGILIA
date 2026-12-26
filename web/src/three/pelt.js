/**
 * Skin, fur, eyes and collar of the pets.
 *
 * The colours and the fine hair of a coat are pictures; how long the hair is and which way it lies is
 * stored in the mesh. Over the skin lie thin layers with holes, from the roots of the hair to the tips.
 * The light is what the street has at this place, from six sides, plus the nearest lamps and the sun as
 * lights of their own with real shadows (shade.js). The road under the pet uses the same shadows.
 */
import {
  CustomBlending, DataTexture, DoubleSide, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, OneFactor, OneMinusSrcAlphaFactor, RepeatWrapping, RGBAFormat, ShaderMaterial, SkinnedMesh, UnsignedByteType, Vector3,
} from "/vendor/three/three.js";
import { FILM_GLSL, LIGHT_GLSL, OUTPUT_GLSL } from "./light.js";
import { SHADE_GLSL } from "./shade.js";
import { AROUND_GLSL } from "./surface.js";

const VERTEX = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
#include <morphtarget_pars_vertex>
#ifdef USE_COLOUR
attribute vec4 color; // of the coat: length of the hair, wet, thin, how much it sees past its own body
#endif
#ifdef FURRY
attribute vec3 _flow;
varying vec3 vFlow;
uniform float uLong;
#endif
uniform vec4 uBreath; // where the ribs are, and how far they move out just now
varying vec3 vAt, vN, vKey;
varying vec4 vMark;
varying vec2 vUv;
#ifdef SHELLS
varying float vTall;
#endif
${SHADE_GLSL}
void main() {
  #include <skinbase_vertex>
  vec3 transformed = position;
  #include <morphtarget_vertex>
  vec3 objectNormal = normal;
  #include <skinnormal_vertex>
  #include <skinning_vertex>
  vec4 at = modelMatrix * vec4(transformed, 1.0);
  vec3 n = normalize(mat3(modelMatrix) * objectNormal);
#ifdef USE_COLOUR
  vMark = color;
#else
  vMark = vec4(0.0, 0.0, 0.0, 1.0);
#endif
  vec3 far = (at.xyz - uBreath.xyz) / 0.17;
  at.xyz += n * uBreath.w * exp(-dot(far, far) * 1.6);
#ifdef FURRY
  vec3 flow = mat3(modelMatrix) * (mat3(skinMatrix) * _flow);
  vFlow = normalize(flow + n * 0.001);
#endif
#ifdef SHELLS
  float tall = (float(gl_InstanceID) + 1.0) / float(SHELLS), len = color.r * uLong;
  at.xyz += n * len * tall * (0.40 - 0.10 * tall) + vFlow * len * tall * sqrt(tall) * 1.05 - vec3(0.0, len * tall * tall * 0.08, 0.0);
  vTall = tall;
#endif
  vAt = at.xyz;
  vN = n;
  vUv = uv;
  vKey = keysOpen(at.xyz + n * 0.004);
  gl_Position = projectionMatrix * viewMatrix * at;
}`;

/** What all parts of a pet use: the light from six sides, the lamps, the sun and the lamp on the collar. */
const LIT = /* glsl */ `
varying vec3 vAt, vN, vKey;
varying vec4 vMark;
varying vec2 vUv;
uniform vec3 uSide[6], uKeyWay[3], uKeyTint[3], uGlowAt, uGlowTint;
${LIGHT_GLSL}
${FILM_GLSL}
${AROUND_GLSL}
vec3 allSides(vec3 n) {
  vec3 s = n * n;
  return s.x * (n.x > 0.0 ? uSide[0] : uSide[1]) + s.y * (n.y > 0.0 ? uSide[2] : uSide[3]) + s.z * (n.z > 0.0 ? uSide[4] : uSide[5]);
}
vec3 collarGlow(vec3 at, vec3 n) {
  vec3 to = uGlowAt - at;
  float d2 = dot(to, to);
  return uGlowTint * (max(dot(n, to) * inversesqrt(d2) + 0.25, 0.0) * 0.0009 / (d2 + 0.0004));
}
vec3 bumped(sampler2D picture, float strength, vec3 flat0, out float shade) {
  vec3 detail = texture2D(picture, vUv).rgb;
  shade = detail.b;
  vec2 m = (detail.rg * 2.0 - 1.0) * vec2(strength, -strength);
  vec3 q0 = dFdx(vAt), q1 = dFdy(vAt);
  vec2 s0 = dFdx(vUv), s1 = dFdy(vUv);
  vec3 q1p = cross(q1, flat0), q0p = cross(flat0, q0);
  vec3 tx = q1p * s0.x + q0p * s1.x, ty = q1p * s0.y + q0p * s1.y;
  float most = max(dot(tx, tx), dot(ty, ty)), unit = most == 0.0 ? 0.0 : inversesqrt(most);
  return normalize(tx * (m.x * unit) + ty * (m.y * unit) + flat0);
}
// The highlight of one lamp on something wet or polished; a is how rough it is.
float gleam(vec3 n, vec3 eye, vec3 way, float a) {
  vec3 h = normalize(way + eye);
  float nl = max(dot(n, way), 0.0), nv = max(dot(n, eye), 0.03), nh = max(dot(n, h), 0.0), vh = max(dot(eye, h), 0.0);
  float a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0, k = a * 0.5;
  return nl * (0.04 + 0.96 * pow(1.0 - vh, 5.0)) * a2 / (d * d) * 0.25 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k));
}
vec3 gloss(vec3 n, vec3 eye, float a, float open) {
  float edge = 0.04 + 0.96 * pow(1.0 - max(dot(n, eye), 0.0), 5.0);
  vec3 c = around(vAt, reflect(-eye, n), a) * edge * open;
  for (int i = 0; i < 3; i++) c += uKeyTint[i] * (vKey[i] * gleam(n, eye, uKeyWay[i], a));
  return c;
}
`;

/** Hair in the light: dull across, a soft sheen along, and bright at the rim when a lamp is behind it. */
const HAIR = /* glsl */ `
varying vec3 vFlow;
uniform sampler2D uCoat;
vec3 hairLight(vec3 n, vec3 eye, float tall, float open, float grain, vec3 colour) {
  vec3 t = normalize(vFlow + n * (0.25 + 0.35 * grain)), soft = allSides(n) * open, sheen = vec3(0.0), rim = vec3(0.0);
  float edge = 1.0 - abs(dot(n, eye));
  for (int i = 0; i < 3; i++) {
    vec3 way = uKeyWay[i], lit = uKeyTint[i] * vKey[i];
    float nl = dot(n, way), tl = dot(t, way), wrap = clamp((nl + 0.28) / 1.28, 0.0, 1.0);
    soft += lit * wrap * wrap * mix(1.0, sqrt(max(0.0, 1.0 - tl * tl)), 0.45) * mix(0.55, 1.0, open);
    float th = dot(t, normalize(way + eye)), along = sqrt(max(0.0, 1.0 - th * th));
    sheen += lit * (pow(along, 90.0) * 0.10 + pow(along, 18.0) * 0.05) * smoothstep(-0.15, 0.35, nl);
    rim += lit * pow(max(dot(-way, eye), 0.0), 3.0) * edge * edge * 0.9;
  }
  soft += collarGlow(vAt, n) * open;
  return colour * soft + (sheen * (0.35 + 0.65 * tall) + rim * tall) * mix(colour, vec3(dot(colour, vec3(0.333))), 0.25) * 1.6 + sheen * 0.05;
}
`;

const SKIN = /* glsl */ `
${LIT}
${HAIR}
uniform sampler2D uDetail, uStrand;
void main() {
  vec3 flat0 = normalize(gl_FrontFacing ? vN : -vN), eye = normalize(cameraPosition - vAt);
  float shade, wet = vMark.g, thin = vMark.b;
  vec3 n = bumped(uDetail, 1.0, flat0, shade);
  vec3 colour = texture2D(uCoat, vUv).rgb;
  float hairy = clamp(vMark.r * 6.0, 0.0, 1.0), open = pow(clamp(vMark.a, 0.0, 1.0), 1.4) * shade;
#ifdef COVERED
  colour *= mix(1.0, 0.62, hairy); // the roots under the hair
#endif
  vec3 c = hairLight(n, eye, 0.6, open, 0.0, colour);
  // bare and wet: nose, lips and the rims of the eyes
  if (wet > 0.03) {
    vec3 rough = normalize(n + (texture2D(uStrand, vUv * 26.0).gbr - 0.5) * 0.34 * wet); // the fine pebbles of a nose
    c += gloss(rough, eye, 0.46, open * 0.8 + 0.2) * wet;
  }
  // light comes through the ears
  if (thin > 0.03) {
    vec3 behind = allSides(-flat0) * 0.5;
    for (int i = 0; i < 3; i++) behind += uKeyTint[i] * max(dot(-flat0, uKeyWay[i]), 0.0);
    c += behind * thin * (1.0 - hairy * 0.6) * vec3(0.105, 0.046, 0.030);
  }
  gl_FragColor = vec4(through(c, vAt), 1.0);
  ${OUTPUT_GLSL}
}`;

const SHELL = /* glsl */ `
${LIT}
${HAIR}
varying float vTall;
uniform sampler2D uStrand;
uniform float uGrain;
void main() {
  vec2 cell = vUv * uGrain, wx = dFdx(cell), wy = dFdy(cell);
  vec4 hair = texture2D(uStrand, cell), lock = texture2D(uStrand, cell * 0.31 + 0.37);
  // near: single hairs · far: hairs smaller than a pixel only make the layer thinner; locks of hair stay
  float size = log2(max(dot(wx, wx), dot(wy, wy)) * float(STRAND * STRAND)) * 0.5;
  float blur = clamp(size - 0.4, 0.0, 1.0), blur2 = clamp(size - 2.1, 0.0, 1.0);
  float tall = hair.r * 0.80 + lock.r * 0.30;
  float near = smoothstep(vTall - 0.10, vTall + 0.12, tall), dense = pow(1.0 - vTall * 0.96, 1.25) * 0.62;
  float clump = smoothstep(vTall - 0.28, vTall + 0.24, 0.16 + lock.r * 0.86) * (0.80 - 0.30 * vTall);
  float cover = mix(near, mix(clump, dense, blur2), blur) * smoothstep(0.015, 0.06, vMark.r);
  if (cover < 0.02) discard;
  vec3 n = normalize(vN), eye = normalize(cameraPosition - vAt);
  float tone = mix(mix(hair.g, 0.5, blur), mix(lock.g, 0.5, blur2), 0.45);
  vec3 colour = texture2D(uCoat, vUv).rgb * mix(0.55, 1.16, pow(vTall, 0.75)) * (0.80 + 0.40 * tone);
  vec3 c = hairLight(n, eye, vTall, mix(pow(clamp(vMark.a, 0.0, 1.0), 1.4), 1.0, 0.12 * vTall) * mix(0.72, 1.0, vTall), hair.b - 0.5, colour);
  gl_FragColor = vec4(through(c, vAt), cover);
  ${OUTPUT_GLSL}
  gl_FragColor.rgb *= gl_FragColor.a;
}`;

/** A ball whose uv tells how far (in half turns) and in which direction a point lies from straight ahead. */
const EYE = /* glsl */ `
${LIT}
uniform vec3 uIris[2];
uniform float uPupil, uSlit;
float rnd(float p) { return fract(sin(p * 127.1) * 43758.5453); }
float ray(float a, float n) { float x = a * n, i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(rnd(mod(i, n)), rnd(mod(i + 1.0, n)), f); }
void main() {
  vec3 n = normalize(vN), eye = normalize(cameraPosition - vAt);
  vec2 q = (vUv - 0.5) * 180.0; // degrees from the middle of the eye
  // the iris lies a little behind the clear front: it moves against it when seen from the side
  vec3 px = dFdx(vAt), py = dFdy(vAt);
  vec2 ux = dFdx(q), uy = dFdy(q);
  vec3 r1 = cross(py, n), r2 = cross(n, px);
  float det = dot(px, r1), sgn = det < 0.0 ? -1.0 : 1.0;
  vec3 gx = (ux.x * r1 + uy.x * r2) * sgn, gy = (ux.y * r1 + uy.y * r2) * sgn;
  vec3 seen = refract(-eye, n, 0.75);
  vec2 slip = vec2(dot(seen, gx), dot(seen, gy)) / max(abs(det), 1e-12);
  float size = length(slip);
  float far0 = length(q), dome = smoothstep(66.0, 30.0, far0);
  q += slip / max(size, 1e-6) * min(size * 0.0016, 9.0) * dome;
  float far = length(q), a = atan(q.y, q.x) / 6.2831853 + 0.5;
  float fibre = 0.55 * ray(a, 71.0) + 0.45 * ray(a + 0.013 * sin(far * 0.5), 163.0);
  float inner = smoothstep(52.0, 22.0, far + 8.0 * (fibre - 0.5));
  vec3 iris = mix(uIris[0], uIris[1], inner) * (0.62 + 0.75 * fibre);
  iris *= mix(0.16, 1.0, smoothstep(62.0, 49.0, far)); // the dark ring around it
  vec2 hole = vec2(q.x / mix(1.0, 0.34, uSlit), q.y / mix(1.0, 1.12, uSlit));
  iris *= smoothstep(uPupil - 2.6, uPupil + 3.4, length(hole) + (fibre - 0.5) * 0.8);
  vec3 white = vec3(0.16, 0.105, 0.085);
  vec3 colour = mix(iris + 0.0025, white, smoothstep(62.0, 70.0, far));
  // the upper lid shades the eye
  float lid = smoothstep(33.0, 6.0, (vUv.y - 0.5) * -180.0 * -1.0) * 0.72 + 0.28;
  vec3 soft = allSides(n) * 0.8;
  for (int i = 0; i < 3; i++) {
    // the clear front gathers light on the side of the iris away from the lamp
    float straight = max(dot(n, uKeyWay[i]), 0.0), across = max(dot(normalize(reflect(-uKeyWay[i], n) + n * 0.4), eye), 0.0);
    soft += uKeyTint[i] * vKey[i] * (straight * 0.75 + 0.35 * across * dome);
  }
  soft += collarGlow(vAt, n);
  vec3 c = colour * soft * lid;
  float edge = 0.028 + 0.972 * pow(1.0 - max(dot(n, eye), 0.0), 5.0);
  vec3 way = reflect(-eye, n);
  c += around(vAt, way, 0.02) * edge * 1.35 * mix(0.45, 1.0, lid);
  for (int i = 0; i < 3; i++) {
    float d = max(dot(way, uKeyWay[i]), 0.0);
    c += uKeyTint[i] * vKey[i] * edge * (smoothstep(0.9925, 0.9965, d) * 34.0 + pow(d, 220.0) * 1.2);
  }
  gl_FragColor = vec4(through(c, vAt), 1.0);
  ${OUTPUT_GLSL}
}`;

/** Teeth, claws, tongue: their colour is in the mesh. Collar, brass and beak work the same way. */
const PART = /* glsl */ `
${LIT}
uniform vec3 uTint;
uniform float uRough, uMetal, uGlint;
void main() {
  vec3 n = normalize(gl_FrontFacing ? vN : -vN), eye = normalize(cameraPosition - vAt);
  vec3 colour = vMark.rgb * uTint;
  float open = 1.0;
#ifdef WOVEN
  colour = uTint;
  vec2 w = vUv * vec2(230.0, 15.0);
  float twill = sin((w.x + w.y * 1.6) * 3.14159265), across = abs(vUv.y - 0.5) * 2.0;
  float far = clamp(1.0 - fwidth(w.x) * 0.9, 0.0, 1.0);
  colour *= 1.0 + 0.22 * twill * far;
  float seam = smoothstep(0.045, 0.02, abs(across - 0.74)) * step(0.32, fract(vUv.x * 62.0));
  colour = mix(colour, vec3(0.55, 0.50, 0.42), seam * 0.75 * far);
  colour *= mix(0.62, 1.0, smoothstep(1.0, 0.86, across));
#endif
#ifdef MOUTH
  open = 0.8;
#endif
  vec3 soft = allSides(n) * open;
  for (int i = 0; i < 3; i++) soft += uKeyTint[i] * vKey[i] * max(dot(n, uKeyWay[i]), 0.0) * open;
  soft += collarGlow(vAt, n);
  vec3 c = colour * soft * (1.0 - uMetal);
  if (uMetal > 0.5) {
    c += around(vAt, reflect(-eye, n), uRough) * uTint;
    for (int i = 0; i < 3; i++) c += uKeyTint[i] * vKey[i] * gleam(n, eye, uKeyWay[i], uRough) * uTint * 16.0;
  } else c += gloss(n, eye, uRough, open) * uGlint;
  gl_FragColor = vec4(through(c, vAt), 1.0);
  ${OUTPUT_GLSL}
}`;

const LAMP = /* glsl */ `
${LIT}
uniform vec3 uFlame;
uniform float uLit;
void main() {
  vec3 n = normalize(vN), eye = normalize(cameraPosition - vAt);
  float straight = max(dot(n, eye), 0.0);
  vec3 c = uFlame * uLit * (0.35 + 1.5 * pow(straight, 3.0)) + vec3(0.5, 0.45, 0.38) * allSides(n) * (1.0 - 0.6 * uLit);
  c += gloss(n, eye, 0.08, 1.0);
  gl_FragColor = vec4(through(c, vAt), 1.0);
  ${OUTPUT_GLSL}
}`;

const STRAND = 256;
let strands = null;
/** Hairs seen from their tips: red how tall each one is, green how light, blue how it is turned. */
function strandPicture() {
  if (strands) return strands;
  const n = STRAND, cells = 64, size = n / cells, data = new Uint8Array(n * n * 4);
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  for (let i = 0; i < n * n; i += 1) data.set([0, 128, 128, 255], i * 4);
  for (let j = 0; j < cells; j += 1) {
    for (let i = 0; i < cells; i += 1) {
      const x = (i + 0.2 + 0.6 * random()) * size, y = (j + 0.2 + 0.6 * random()) * size, r = size * (0.42 + 0.16 * random());
      const tall = 0.42 + 0.58 * random(), tone = random() * 255, turn = random() * 255;
      for (let dy = -3; dy <= 3; dy += 1) {
        for (let dx = -3; dx <= 3; dx += 1) {
          const px = Math.floor(x) + dx, py = Math.floor(y) + dy, d = Math.hypot(px + 0.5 - x, py + 0.5 - y) / r;
          if (d >= 1) continue;
          const at = (((py + n) % n) * n + ((px + n) % n)) * 4, h = tall * (1 - d ** 2.2) * 255;
          if (h > data[at]) data.set([h, tone, turn, 255], at);
        }
      }
    }
  }
  strands = new DataTexture(data, n, n, RGBAFormat, UnsignedByteType);
  strands.wrapS = strands.wrapT = RepeatWrapping;
  strands.magFilter = LinearFilter;
  strands.minFilter = LinearMipmapLinearFilter;
  strands.generateMipmaps = true;
  strands.needsUpdate = true;
  return strands;
}

/**
 * The materials of one pet.
 * @param light the light of the street · slots its shared pictures · lit the light at the pet (shade.js)
 * @param look { iris: [outer, inner], pupil degrees [by day, by night], slit 0–1, long metres, grain } · shells how many layers of hair
 */
export function createPelt({ light, slots, lit, look, shells = 12, direct = false, haze = 5 }) {
  const made = [];
  const shared = { ...light.uniforms, ...slots, ...lit.uniforms, uBreath: { value: lit.breath }, uLong: { value: look.long ?? 0.02 } };
  const base = { ...(direct ? { DIRECT: 1 } : {}), HAZE_LAMPS: haze };
  function make(fragmentShader, defines = {}, own = {}, options = {}) {
    const material = new ShaderMaterial({ vertexShader: VERTEX, fragmentShader, defines: { ...base, ...defines }, uniforms: { ...shared, ...own }, toneMapped: false, ...options });
    made.push(material);
    return material;
  }
  const coat = { value: null }, detail = { value: null };
  const collar = { value: new Vector3(0.05, 0.16, 0.12) }, lampLit = { value: 1 };
  const part = (tint, rough, metal, glint, defines) => make(PART, { USE_COLOUR: 1, ...defines }, { uTint: { value: new Vector3(...tint) }, uRough: { value: rough }, uMetal: { value: metal }, uGlint: { value: glint } }, { side: DoubleSide });
  const materials = {
    Coat: make(SKIN, { USE_COLOUR: 1, FURRY: 1, ...(shells ? { COVERED: 1 } : {}) }, { uCoat: coat, uDetail: detail, uStrand: { value: strandPicture() } }),
    Eye: make(EYE, {}, { uIris: { value: look.iris.map((c) => new Vector3(...c)) }, uPupil: { value: look.pupil[1] }, uSlit: { value: look.slit ?? 0 } }),
    Bits: part([1, 1, 1], 0.32, 0, 0.9, { MOUTH: 1 }),
    Collar: make(PART, { WOVEN: 1 }, { uTint: collar, uRough: { value: 0.7 }, uMetal: { value: 0 }, uGlint: { value: 0.35 } }, { side: DoubleSide }),
    Brass: make(PART, {}, { uTint: { value: new Vector3(0.83, 0.6, 0.27) }, uRough: { value: 0.28 }, uMetal: { value: 1 }, uGlint: { value: 1 } }),
    Lamp: make(LAMP, {}, { uFlame: { value: new Vector3(3.2, 1.75, 0.62) }, uLit: lampLit }),
  };
  const hair = shells
    ? make(SHELL, { USE_COLOUR: 1, FURRY: 1, SHELLS: shells, STRAND }, { uCoat: coat, uStrand: { value: strandPicture() }, uGrain: { value: look.grain ?? 15 } }, { transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor })
    : null;

  return {
    materials,
    coat,
    detail,
    collar: collar.value,
    lamp: lampLit,
    pupil: materials.Eye.uniforms.uPupil,
    /** The layers of hair for a body mesh, sharing its shape, its skeleton and its mouth shapes. */
    furFor(body) {
      if (!hair) return null;
      const geometry = new InstancedBufferGeometry(), from = body.geometry;
      geometry.index = from.index;
      Object.assign(geometry.attributes, from.attributes);
      Object.assign(geometry.morphAttributes, from.morphAttributes);
      geometry.morphTargetsRelative = from.morphTargetsRelative;
      geometry.instanceCount = shells;
      const mesh = new SkinnedMesh(geometry, hair);
      mesh.bind(body.skeleton, body.bindMatrix);
      mesh.morphTargetDictionary = body.morphTargetDictionary;
      mesh.morphTargetInfluences = body.morphTargetInfluences;
      mesh.frustumCulled = false;
      mesh.renderOrder = 6;
      return mesh;
    },
    dispose() {
      for (const m of made) m.dispose();
    },
  };
}
