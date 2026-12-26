/**
 * The five things VIGILIA notices during a walk, drawn on the road around the companion as if its lamp
 * threw them there: sound as waves, movement as steps, the place as a dot, the route as dashes ahead, and
 * the surroundings as the wide ring. A drawing, not a reading: outside a walk nothing is measured.
 */
import { AdditiveBlending, BufferAttribute, BufferGeometry, Mesh, ShaderMaterial, Vector2 } from "/vendor/three/three.js";
import { FILM_GLSL, LIGHT_GLSL, OUTPUT_GLSL } from "./light.js";
import { groundAt } from "./ground.js";

/** In the order of SIGNALS in ui/signals.js. */
export const NAMES = Object.freeze(["sound", "movement", "location", "route", "surroundings"]);
const AREA = { x: [-2.9, 3.1], y: [-3.2, 9] }, STEPS = [14, 26];

export function createSignals({ light, direct, haze, at: [cx, cy] }) {
  const own = { uMiddle: { value: new Vector2(cx, cy) }, uShow: { value: 0 }, uPart: { value: new Float32Array(5) }, uBeat: { value: 0 } };
  const points = [], index = [], [nx, ny] = STEPS;
  for (let j = 0; j <= ny; j += 1) {
    for (let i = 0; i <= nx; i += 1) {
      const x = cx + AREA.x[0] + ((AREA.x[1] - AREA.x[0]) * i) / nx, y = cy + AREA.y[0] + ((AREA.y[1] - AREA.y[0]) * j) / ny;
      points.push(x, groundAt(x, -y) + 0.012, -y);
      if (i < nx && j < ny) {
        const a = j * (nx + 1) + i;
        index.push(a, a + 1, a + nx + 1, a + 1, a + nx + 2, a + nx + 1);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(points), 3));
  geometry.setIndex(index);
  const material = new ShaderMaterial({
    uniforms: { ...light.uniforms, ...own }, defines: { ...(direct ? { DIRECT: 1 } : {}), HAZE_LAMPS: haze },
    transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false,
    vertexShader: "varying vec3 vAt;\nvoid main() {\n  vAt = position;\n  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);\n}",
    fragmentShader: /* glsl */ `
varying vec3 vAt;
uniform vec2 uMiddle;
uniform float uShow, uPart[5], uBeat;
${LIGHT_GLSL}
${FILM_GLSL}
float rnd(vec2 p) { return fract(sin(dot(floor(p), vec2(127.1, 311.7))) * 43758.5453); }
// A line of light: soft at its edge, and never thinner than the picture can show.
float line(float d, float wide, float px) { return smoothstep(wide + px, wide - 0.35 * wide - px, abs(d)); }
float shoe(vec2 p) { // the sole and the heel of a print that points ahead
  float sole = length(p / vec2(0.052, 0.088)) - 1.0, heel = length((p + vec2(0.0, 0.135)) / vec2(0.036, 0.044)) - 1.0;
  return min(sole * 0.06, heel * 0.038);
}
void main() {
  vec2 p = vec2(vAt.x, -vAt.z) - uMiddle;
  float r = length(p), px = max(fwidth(p.x), fwidth(p.y)) * 0.75, sum = 0.0, t = uBeat;

  // sound: waves that arrive from both sides
  float side = smoothstep(0.80, 0.93, abs(p.x) / max(r, 0.001));
  float ring = abs(mod(r - 0.42 + 0.02 * sin(t * 3.0), 0.17) - 0.085), inside = step(0.42, r) * step(r, 1.1);
  sum += uPart[0] * line(ring - 0.085, 0.013, px) * side * inside * (0.45 + 0.55 * sin(r * 14.0 + t * 5.0)) * 1.25;

  // movement: the steps of somebody who walks beside it, each lit as it is taken
  vec2 walk = p - vec2(1.0, 0.0);
  for (int i = 0; i < 8; i++) {
    float k = float(i), at = -2.85 + 0.36 * k, foot = mod(k, 2.0) * 2.0 - 1.0;
    float age = mod(t * 1.7 - k, 11.0);
    float on = 0.28 + 0.72 * smoothstep(0.0, 0.25, age) * smoothstep(5.5, 1.0, age);
    sum += uPart[1] * smoothstep(px, -px, shoe(walk - vec2(foot * 0.085, at))) * on;
  }

  // the place: a dot, and how sure it is
  float q = length(walk - vec2(0.0, 0.12));
  float wave = fract(t * 0.42);
  sum += uPart[2] * (smoothstep(0.062 + px, 0.062 - px, q) * 1.2 + line(q - 0.20, 0.010, px) * 0.8 + line(q - 0.20 - 0.22 * wave, 0.009, px) * (1.0 - wave) * 0.7);

  // the route: dashes that go ahead to the next lamp
  float ahead = p.y - 0.62, bend = 1.0 - 0.55 * smoothstep(0.0, 7.0, ahead);
  float dash = smoothstep(0.0, 0.05, 0.19 - abs(mod(ahead - t * 0.5, 0.62) - 0.31));
  sum += uPart[3] * line(p.x - bend, 0.027, px) * dash * smoothstep(0.0, 0.2, ahead) * smoothstep(8.2, 5.5, ahead) * 1.1;

  // the surroundings: a wide ring with marks, and a look around it
  float a = atan(p.x, p.y), marks = smoothstep(0.012 + px, 0.004, abs(fract(a * 7.63944 + 0.5) - 0.5) / 7.63944 * r);
  float sweep = pow(0.5 + 0.5 * cos(a - t * 0.55), 14.0);
  sum += uPart[4] * (line(r - 1.75, 0.011, px) * (0.55 + 1.1 * sweep) + marks * step(1.66, r) * step(r, 1.75) * 0.6);

  if (sum < 0.002) discard;
  float reach = uShow * 11.0;
  sum *= smoothstep(reach, reach - 1.6, r);
  // it lands on asphalt: the grain of the road shows in it
  float grain = 0.72 + 0.4 * rnd(vAt.xz * 260.0) + 0.22 * (rnd(vAt.xz * 90.0) - 0.5);
  float power = 2.1 + 1.5 * uSkyHigh.y * 2.0 + 0.9 * dot(uSunTint, vec3(0.2));
  gl_FragColor = vec4(vec3(1.0, 0.70, 0.32) * sum * power * grain, 1.0);
#ifdef DIRECT
  gl_FragColor.rgb = max(film(gl_FragColor.rgb) - film(vec3(0.0)), 0.0);
#endif
}`,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 8;
  mesh.visible = false;
  let on = false, picked = -1;
  return {
    mesh,
    show(next) {
      on = next;
      if (on) mesh.visible = true;
    },
    /** The one somebody is reading about: 0 to 4, or −1 for all of them. */
    pick(i) {
      picked = i;
    },
    update(dt) {
      if (!mesh.visible) return;
      const soft = (rate) => (dt ? 1 - Math.exp(-dt * rate) : 1), part = own.uPart.value;
      own.uBeat.value += dt;
      own.uShow.value += ((on ? 1 : 0) - own.uShow.value) * soft(on ? 1.9 : 5);
      for (let i = 0; i < 5; i += 1) part[i] += ((picked < 0 ? 0.8 : i === picked ? 1.45 : 0.16) - part[i]) * soft(6);
      if (!on && own.uShow.value < 0.02) mesh.visible = false;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      mesh.removeFromParent();
    },
  };
}
