/**
 * What everything in the street shares: the hour, the sky, the sun, the five lamps, the windows, the rain
 * and the haze. All materials read these values as uniforms, so one change reaches all of them.
 *
 * The light itself was calculated once in Blender, each kind apart (scripts/street/bake.py). Here every
 * kind only gets its colour and its strength. The sun always shines from the same side: its height and
 * colour follow the real sun over Bengaluru, its direction does not.
 */
import { Vector2, Vector3 } from "/vendor/three/three.js";
import { sunAt } from "../environment/sun.js";
import { STREET } from "./street-assets.js";

/** The five lamps on the way, one for each step from L0 to L4: how far along the street they stand. */
export const LAMP_AT = Object.freeze(STREET.lamps.map((l) => l[1]));

// By the height of the sun: the sky at the horizon, just above it, in the middle and overhead; the sun;
// how bright the street lamps and the windows are; how long the camera lets light in.
const HOURS = [
  [-18, [0.105, 0.08, 0.078], [0.07, 0.07, 0.1], [0.028, 0.046, 0.095], [0.01, 0.02, 0.052], [0, 0, 0], 1, 1, 1.32],
  [-8, [0.15, 0.1, 0.092], [0.1, 0.088, 0.12], [0.042, 0.064, 0.128], [0.014, 0.028, 0.072], [0, 0, 0], 1, 1, 1.28],
  [-3.5, [0.42, 0.26, 0.2], [0.3, 0.24, 0.27], [0.1, 0.15, 0.28], [0.035, 0.07, 0.17], [0, 0, 0], 1, 0.95, 1.08],
  [0.5, [0.95, 0.55, 0.32], [0.62, 0.47, 0.42], [0.28, 0.34, 0.46], [0.1, 0.18, 0.34], [1.5, 0.68, 0.26], 0.6, 0.7, 0.86],
  [7, [1.0, 0.8, 0.58], [0.74, 0.69, 0.66], [0.42, 0.52, 0.68], [0.18, 0.3, 0.54], [3.1, 2.1, 1.15], 0, 0.3, 0.62],
  [24, [0.88, 0.88, 0.88], [0.7, 0.78, 0.88], [0.46, 0.6, 0.82], [0.24, 0.38, 0.68], [4.1, 3.5, 2.75], 0, 0.16, 0.54],
  [60, [0.85, 0.88, 0.92], [0.66, 0.77, 0.9], [0.42, 0.58, 0.84], [0.2, 0.34, 0.66], [4.5, 4.1, 3.5], 0, 0.14, 0.51],
];
const LAMP_COLOUR = [1.1, 0.836, 0.528];

export function createLight() {
  const u = {
    uTime: { value: 0 },
    uSky: { value: Array.from({ length: 4 }, () => new Vector3()) },
    uSkyHigh: { value: new Vector3() }, // what the sky gives to a face that looks up
    uSkyLow: { value: new Vector3() }, // and to a wall
    uSunTint: { value: new Vector3() },
    uSunWay: { value: new Vector3(STREET.sun[0], STREET.sun[2], -STREET.sun[1]).normalize() },
    uLampTint: { value: new Vector3(...LAMP_COLOUR) },
    uLamp: { value: STREET.lamps.map(([x, y, z]) => new Vector3(x, z, -y)) },
    uOn: { value: [1, 1, 1, 1, 1] },
    uHouse: { value: 1 },
    uRain: { value: 0 },
    uCloud: { value: 0.3 },
    uHaze: { value: 0.002 },
    uExposure: { value: 1.5 },
    uWind: { value: new Vector2(0.8, -0.35) },
    uBreeze: { value: 0.5 },
  };
  const steps = [1, 1, 1, 1, 1];
  let altitude = -18, power = 1, film = 1, wide = 1;

  /** @param when a Date · weather { cloud 0–1, rain mm/h, wind m/s, windFrom degrees, visibility km } or null */
  function set({ when, weather = null }) {
    altitude = sunAt(when).altitude;
    let i = 1;
    while (i < HOURS.length - 1 && HOURS[i][0] < altitude) i += 1;
    const [a, b] = [HOURS[i - 1], HOURS[i]], t = Math.max(0, Math.min(1, (altitude - a[0]) / (b[0] - a[0])));
    const mix = (n, out) => out.set(...a[n].map((v, k) => v + (b[n][k] - v) * t)), one = (n) => a[n] + (b[n] - a[n]) * t;
    const cloud = weather?.cloud ?? 0.3, rain = weather?.rain ?? 0, grey = Math.max(0, cloud - 0.5) * 2;
    u.uSky.value.forEach((v, k) => {
      mix(k + 1, v);
      const l = v.x * 0.3 + v.y * 0.59 + v.z * 0.11, night = altitude < -6;
      // clouds over a city: grey by day, and by night they give the light of the lamps back
      v.lerp(night ? new Vector3(0.1, 0.082, 0.075).multiplyScalar(1 - 0.14 * k) : new Vector3(l * 0.98, l, l * 1.03).multiplyScalar(1 - 0.12 * grey), grey * 0.75);
    });
    const [s0, s1, s2, s3] = u.uSky.value;
    u.uSkyHigh.value.set(0, 0, 0).addScaledVector(s1, 0.24).addScaledVector(s2, 0.44).addScaledVector(s3, 0.32);
    u.uSkyLow.value.set(0, 0, 0).addScaledVector(s0, 0.36).addScaledVector(s1, 0.34).addScaledVector(s2, 0.25).addScaledVector(s3, 0.05);
    // by day sunlit walls and ground light the shade as well, at night the lit houses across the road do
    const day = 1 + 0.4 * Math.max(0, Math.min(1, altitude / 12)) * (1 - 0.7 * grey), dark = Math.max(0, Math.min(1, (-altitude - 3) / 6));
    u.uSkyHigh.value.multiplyScalar(day);
    u.uSkyLow.value.multiplyScalar(day);
    u.uSkyLow.value.lerp(new Vector3(0.062, 0.052, 0.046), dark * 0.6);
    mix(5, u.uSunTint.value).multiplyScalar(1 - 0.93 * grey);
    power = one(6) > 0 ? one(6) : rain > 2 && altitude < 12 ? 0.6 : 0;
    u.uHouse.value = one(7);
    film = one(8) * (1 + 0.35 * grey * (altitude > 0 ? 1 : 0));
    expose();
    u.uRain.value = Math.min(1, rain / 5);
    u.uCloud.value = cloud;
    const seen = weather?.visibility ?? 12;
    u.uHaze.value = Math.min(0.02, 0.0011 + 0.0085 / Math.max(0.6, seen) + 0.0018 * Math.min(1, rain / 4));
    u.uBreeze.value = Math.min(2, (weather?.wind ?? 2.4) / 5);
    const to = ((weather?.windFrom ?? 250) + 180) * (Math.PI / 180);
    u.uWind.value.set(Math.sin(to), -Math.cos(to));
    lamps();
  }
  function expose() {
    u.uExposure.value = film * wide ** Math.max(0, Math.min(1, (altitude + 2) / 8));
  }
  function lamps() {
    steps.forEach((v, i) => (u.uOn.value[i] = v * power));
  }

  set({ when: new Date() });
  return {
    uniforms: u,
    set,
    get altitude() {
      return altitude;
    },
    /** How much wider than in the sun the camera opens at this place by day, as an eye does in the shade (1: not at all). */
    open(times) {
      if (Math.abs(times - wide) < 0.002) return;
      wide = times;
      expose();
    },
    /** How bright each of the five lamps is, 0 to 1; by day they stay off unless `always`. */
    lamps(values, always = false) {
      values.forEach((v, i) => (steps[i] = v));
      if (always) u.uOn.value.forEach((_, i) => (u.uOn.value[i] = steps[i] * Math.max(power, 0.8)));
      else lamps();
    },
  };
}

/** The sky in one direction, the haze between two points, and the film: the same for every material. */
export const LIGHT_GLSL = /* glsl */ `
#ifndef HAZE_LAMPS
#define HAZE_LAMPS 5
#endif
uniform vec3 uSky[4], uSkyHigh, uSkyLow, uSunTint, uSunWay, uLampTint, uLamp[5];
uniform float uOn[5], uHouse, uRain, uCloud, uHaze, uExposure, uTime;
vec3 skyAt(vec3 d) {
  float h = max(d.y, 0.0);
  vec3 c = mix(uSky[0], uSky[1], smoothstep(0.0, 0.1, h));
  c = mix(c, uSky[2], smoothstep(0.06, 0.38, h));
  return mix(c, uSky[3], smoothstep(0.3, 1.0, h));
}
// Light of the lamps on the drops and the dust between the eye and a point, below the lamps only.
vec3 lampHaze(vec3 from, vec3 way, float far) {
  float top = uLamp[0].y, begin = 0.0, end = far;
  if (from.y > top) begin = way.y < -0.001 ? (from.y - top) / -way.y : far;
  else if (way.y > 0.001) end = min(far, (top - from.y) / way.y);
  if (end <= begin) return vec3(0.0);
  float sum = 0.0;
  for (int i = 0; i < HAZE_LAMPS; i++) {
    vec3 q = from - uLamp[i];
    float b = dot(way, q), s = inversesqrt(max(dot(q, q) - b * b, 0.05));
    sum += uOn[i] * s * (atan((end + b) * s) - atan((begin + b) * s));
  }
  return uLampTint * sum * uHaze * 7.0;
}
vec3 through(vec3 c, vec3 at) {
  vec3 way = at - cameraPosition;
  float far = length(way);
  way /= far;
  float clear = exp(-uHaze * far);
  c = c * clear + mix(uSky[0], uSky[1], 0.4) * (1.0 - clear);
#ifndef PLAIN
  c += lampHaze(cameraPosition, way, far);
#endif
  return c;
}
`;

/** AgX with the "medium high contrast" look of Blender, after three.js and Filament. */
export const FILM_GLSL = /* glsl */ `
vec3 film(vec3 c) {
  const mat3 TO = mat3(0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.0880, 0.0433, 0.0113, 0.8956);
  const mat3 BACK = mat3(1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187);
  const mat3 IN = mat3(0.856627153315983, 0.137318972929847, 0.11189821299995, 0.0951212405381588, 0.761241990602591, 0.0767994186031903, 0.0482516061458583, 0.101439036467562, 0.811302368396859);
  const mat3 OUT = mat3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826, -0.11060664309660323, 1.157823702216272, -0.11060664309660294, -0.016493938717834573, -0.016493938717834257, 1.2519364065950405);
  c = IN * (TO * (c * uExposure));
  c = clamp((log2(max(c, 1e-10)) + 12.47393) / 16.5, 0.0, 1.0);
  c = clamp((c - 0.4) * 1.2 + 0.4, 0.0, 1.0);
  vec3 c2 = c * c, c4 = c2 * c2;
  c = 15.5 * c4 * c2 - 40.14 * c4 * c + 31.96 * c4 - 6.868 * c2 * c + 0.4298 * c2 + 0.1191 * c - 0.00232;
  c = clamp(BACK * pow(max(OUT * c, 0.0), vec3(2.2)), 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(max(c, 1e-6), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
float grainAt(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))) - 0.5; }
`;

/** The last line of every material: straight to the screen, or to finish.js as plain light. */
export const OUTPUT_GLSL = /* glsl */ `
#ifdef DIRECT
  gl_FragColor.rgb = film(gl_FragColor.rgb) + grainAt(gl_FragCoord.xy) / 200.0;
#endif
`;
