/**
 * What everything in the harbour shares: the time, the sun and the moon, the colours of the sky, the wind,
 * the tide and the lamps. Materials read these values as uniforms, so one change reaches all of them.
 */
import { Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, Vector2, Vector3, Vector4 } from "/vendor/three/three.js";
import { moonAt, sunAt } from "../environment/sun.js";

/** The harbour looks north-east, so the evening sun lights it from the sea. */
const FACING = 50;
export const LAMPS = 7;

/** Where something in the sky stands, as a direction in the scene. */
export function direction({ altitude, azimuth }, out = new Vector3()) {
  const a = (altitude * Math.PI) / 180, b = ((azimuth - FACING) * Math.PI) / 180;
  return out.set(Math.sin(b) * Math.cos(a), Math.sin(a), -Math.cos(b) * Math.cos(a));
}

// By the height of the sun: sky overhead, sky in the middle, sky at the horizon, glow around the sun and
// how strong; the key light and how strong; light from the sky and from the ground and how strong; how
// much the lamps show; the deep and the shallow sea.
const SKY = [
  [-16, "#071524", "#0e2437", "#234058", "#000000", 0, "#a8c4e4", 0.95, "#35557a", "#141b22", 0.62, 1, "#0a2231", "#153c46"],
  [-9, "#10263f", "#2a4060", "#6a5f78", "#a04f5a", 0.22, "#b9c6e2", 0.8, "#4c6284", "#23242c", 0.66, 1, "#122c3d", "#1f4a53"],
  [-4, "#2c5177", "#8c7396", "#f09a78", "#ff7747", 0.42, "#e8b3a4", 0.9, "#8480a0", "#4b4040", 0.86, 0.9, "#214459", "#3e6a6c"],
  [0, "#5486ab", "#e8ab9f", "#ffb887", "#ff8a45", 0.5, "#ffa766", 1.8, "#b7a3aa", "#735c50", 1.0, 0.6, "#2b5a70", "#5c8b80"],
  [5, "#6aa3c8", "#edcbb2", "#ffd49b", "#ffb466", 0.45, "#ffc78d", 2.7, "#c9c6bf", "#8f765f", 1.08, 0.18, "#2c667e", "#6ba691"],
  [14, "#649fc0", "#accfd2", "#efe4c8", "#ffe0a8", 0.3, "#ffe6c0", 3.1, "#cbdde0", "#a08e70", 1.1, 0, "#27687f", "#6fb09b"],
  [40, "#5b9cc4", "#9dcbd9", "#deeae2", "#fff1cf", 0.22, "#fff2dd", 3.3, "#cfe5ec", "#a89c7e", 1.15, 0, "#236a86", "#70b6a3"],
].map((row) => row.map((v) => (typeof v === "string" ? new Color(v) : v)));

/** Small waves for the water and soft noise for clouds and foam, drawn once and tiling. */
function noise(size = 128) {
  let seed = 4211;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const waves = Array.from({ length: 26 }, () => {
    const angle = random() * Math.PI * 2, k = 2 + random() * 11;
    const x = Math.round(Math.cos(angle) * k), y = Math.round(Math.sin(angle) * k);
    return [x || 1, y || 1, 1 / Math.hypot(x || 1, y || 1) ** 1.15, random() * 6.283];
  });
  const layers = [4, 8, 16, 32].map((n) => ({ n, at: Float32Array.from({ length: n * n }, random) }));
  const soft = (x, y) => {
    let sum = 0, weight = 0.5;
    for (const { n, at } of layers) {
      const u = (x / size) * n, v = (y / size) * n, i = Math.floor(u), j = Math.floor(v);
      const fu = (u - i) ** 2 * (3 - 2 * (u - i)), fv = (v - j) ** 2 * (3 - 2 * (v - j));
      const g = (a, b) => at[((j + b) % n) * n + ((i + a) % n)];
      sum += weight * ((g(0, 0) * (1 - fu) + g(1, 0) * fu) * (1 - fv) + (g(0, 1) * (1 - fu) + g(1, 1) * fu) * fv);
      weight /= 2;
    }
    return sum / 0.9375;
  };
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let dx = 0, dy = 0, h = 0;
      for (const [kx, ky, a, phase] of waves) {
        const w = ((kx * x + ky * y) / size) * 6.2831853 + phase;
        const slope = a * Math.cos(w);
        dx += slope * kx;
        dy += slope * ky;
        h += a * Math.sin(w);
      }
      data.set([128 + dx * 17, 128 + dy * 17, soft(x, y) * 255, 128 + h * 40].map((v) => Math.max(0, Math.min(255, v))), (y * size + x) * 4);
    }
  }
  const texture = new DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export function createAir() {
  const u = {
    uTime: { value: 0 },
    uSun: { value: new Vector3(0, 1, 0) },
    uMoon: { value: new Vector3(0, -1, 0) },
    uMoonLit: { value: new Vector2(1, 1) }, // lit part, side
    uZenith: { value: new Color() },
    uMiddle: { value: new Color() },
    uHorizon: { value: new Color() },
    uGlow: { value: new Color() },
    uNight: { value: 0 }, // stars and lamps
    uCloudy: { value: 0.25 },
    uKey: { value: new Vector3(0, 1, 0) }, // where the key light comes from: the sun, or the moon at night
    uKeyColour: { value: new Color() },
    uDeep: { value: new Color() },
    uShallow: { value: new Color() },
    uWind: { value: new Vector2(0.8, -0.35) }, // direction the air moves to
    uBreeze: { value: 0.5 }, // 0 still … 1 fresh … 2 storm
    uTide: { value: 0 },
    uRain: { value: 0 },
    uNoise: { value: noise() },
    uLamps: { value: Array.from({ length: LAMPS }, () => new Vector4(0, -100, 0, 0)) },
    uLampColour: { value: new Color("#ffb765") },
  };
  const hemi = { sky: new Color(), ground: new Color(), power: 1 };
  const grey = new Color();
  let altitude = 40;

  /** @param when a Date; @param weather { cloud 0–1, rain mm/h, wind m/s, windFrom degrees } or null */
  function set({ when, weather = null, tide = 0 }) {
    const sun = sunAt(when), moon = moonAt(when);
    altitude = sun.altitude;
    let i = 1;
    while (i < SKY.length - 1 && SKY[i][0] < altitude) i += 1;
    const [a, b] = [SKY[i - 1], SKY[i]];
    const t = Math.max(0, Math.min(1, (altitude - a[0]) / (b[0] - a[0])));
    const colour = (n, out) => out.lerpColors(a[n], b[n], t);
    const number = (n) => a[n] + (b[n] - a[n]) * t;
    colour(1, u.uZenith.value);
    colour(2, u.uMiddle.value);
    colour(3, u.uHorizon.value);
    colour(4, u.uGlow.value).multiplyScalar(number(5));
    colour(6, u.uKeyColour.value).multiplyScalar(number(7));
    colour(8, hemi.sky);
    colour(9, hemi.ground);
    hemi.power = number(10);
    u.uNight.value = number(11);
    colour(12, u.uDeep.value);
    colour(13, u.uShallow.value);

    const cloud = weather?.cloud ?? 0.28, rain = weather?.rain ?? 0;
    const cover = Math.max(0, cloud - 0.45) / 0.55; // under half covered still looks like a fair sky
    for (const name of ["uZenith", "uMiddle", "uHorizon", "uDeep", "uShallow"]) {
      const c = u[name].value;
      const l = (c.r * 0.3 + c.g * 0.59 + c.b * 0.11) * (1 - 0.16 * cover - Math.min(0.2, rain * 0.04));
      c.lerp(grey.setRGB(l * 0.97, l, l * 1.03), cover * (name.startsWith("u") && /Deep|Shallow/.test(name) ? 0.45 : 0.78));
    }
    u.uGlow.value.multiplyScalar(1 - 0.85 * cover);
    u.uKeyColour.value.multiplyScalar(1 - 0.72 * cover);
    hemi.power *= 1 + 0.12 * cover;
    u.uCloudy.value = cloud;
    u.uRain.value = Math.min(1, rain / 6);

    direction(sun, u.uSun.value);
    direction(moon, u.uMoon.value);
    u.uMoonLit.value.set(moon.lit, moon.growing ? 1 : -1);
    if (altitude > -2) u.uKey.value.copy(u.uSun.value).setY(Math.max(0.09, u.uSun.value.y)).normalize();
    else if (moon.altitude > 12) u.uKey.value.copy(u.uMoon.value);
    else u.uKey.value.set(-0.45, 0.72, 0.52).normalize(); // no moon: starlight, so shapes stay readable

    const speed = weather?.wind ?? 2.6;
    u.uBreeze.value = Math.min(2, speed / 5);
    const to = direction({ altitude: 0, azimuth: (weather?.windFrom ?? 250) + 180 });
    u.uWind.value.set(to.x, to.z).normalize();
    u.uTide.value = Math.max(-1.1, Math.min(1.1, tide));
  }

  set({ when: new Date() });
  return {
    uniforms: u,
    hemi,
    set,
    get altitude() {
      return altitude;
    },
    dispose() {
      u.uNoise.value.dispose();
    },
  };
}

/** The clear sky in one direction. The dome, the water and the clouds all use it. */
export const SKY_GLSL = /* glsl */ `
uniform vec3 uSun, uZenith, uMiddle, uHorizon, uGlow;
vec3 skyAt(vec3 d) {
  float h = clamp(d.y, 0.0, 1.0);
  vec3 c = mix(uHorizon, uMiddle, smoothstep(0.0, 0.2, h));
  c = mix(c, uZenith, smoothstep(0.12, 0.8, h));
  float s = max(dot(d, uSun), 0.0);
  c += uGlow * (0.55 * pow(s, 4.0) * (1.0 - smoothstep(0.0, 0.5, h)) + 0.7 * pow(s, 50.0));
  return c;
}`;

/**
 * Adds the shared lamp light to one of three's own materials, and optional movement in the wind.
 * sway: "palm", "grass", "cloth" or "gull" · rim: a soft bright edge, as fur has
 */
export function dress(material, air, { lamps = LAMPS, sway = "", rim = 0 } = {}) {
  const u = air.uniforms;
  material.onBeforeCompile = (shader) => {
    for (const name of ["uTime", "uWind", "uBreeze", "uLamps", "uLampColour", "uHorizon", "uMiddle"]) shader.uniforms[name] = u[name];
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
varying vec3 vWorldAt;
uniform float uTime, uBreeze;
uniform vec2 uWind;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
${SWAY[sway] ?? ""}`)
      .replace("#include <project_vertex>", `#include <project_vertex>
vec4 worldAt = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
worldAt = instanceMatrix * worldAt;
#endif
vWorldAt = (modelMatrix * worldAt).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
varying vec3 vWorldAt;
uniform vec4 uLamps[${LAMPS}];
uniform vec3 uLampColour, uHorizon, uMiddle;`)
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
{
  vec3 worldNormal = inverseTransformDirection(normal, viewMatrix);
  float lit = 0.0;
  for (int i = ${LAMPS - lamps}; i < ${LAMPS}; i++) {
    vec3 to = uLamps[i].xyz - vWorldAt;
    float d2 = dot(to, to) + 0.02;
    lit += uLamps[i].w * max(dot(worldNormal, to) * inversesqrt(d2) * 0.65 + 0.35, 0.0) / (0.35 + d2 * 0.42) * smoothstep(110.0, 20.0, d2);
  }
  lit /= 1.0 + 0.45 * lit; // several lamps close together do not burn out
  reflectedLight.directDiffuse += lit * uLampColour * diffuseColor.rgb;
  ${rim ? `float edge = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
  reflectedLight.indirectDiffuse += edge * ${rim.toFixed(2)} * mix(uMiddle, uHorizon, saturate(worldNormal.y * 0.5 + 0.5));` : ""}
}`);
  };
  material.customProgramCacheKey = () => `harbour-${lamps}-${sway}-${rim}`;
  return material;
}

const SWAY = {
  // The kit is in metres and stands on y = 0, so height is how far a stem can bend.
  palm: `float bend = pow(max(transformed.y, 0.0) / 6.0, 2.0);
float palmAt = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z;
float gust = 0.35 + 0.65 * sin(uTime * 0.7 + palmAt) * 0.5 + 0.12 * sin(uTime * 1.9 + palmAt * 2.0);
transformed.xz += transpose(mat2(instanceMatrix[0].xz, instanceMatrix[2].xz)) * uWind * bend * gust * (0.12 + 0.55 * uBreeze);
transformed.y += bend * 0.09 * uBreeze * sin(uTime * 2.7 + transformed.x * 1.7 + transformed.z * 1.3 + palmAt);`,
  grass: `transformed.xz += uWind * transformed.y * (0.2 + 0.5 * uBreeze) * (0.6 + 0.5 * sin(uTime * 1.6 + instanceMatrix[3].x * 0.9 + instanceMatrix[3].z * 0.7));`,
  cloth: `float free = clamp(transformed.x / 1.6, 0.0, 1.0);
transformed.z += free * (0.05 + 0.16 * uBreeze) * sin(transformed.x * 4.2 - uTime * (2.0 + 3.0 * uBreeze));
transformed.y -= free * free * 0.35 * (1.0 - min(uBreeze, 1.0));`,
  gull: `float beat = sin(uTime * 5.0 + instanceMatrix[3].y * 3.0) * (0.55 + 0.45 * sin(uTime * 0.6 + instanceMatrix[3].y * 5.0));
transformed.y += pow(abs(transformed.x), 1.3) * beat * 0.5;`,
};
