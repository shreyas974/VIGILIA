/**
 * The clay oil lamps on the wall of the contacts: one for each person, and it burns once they have said
 * yes. The lamp itself was made in Blender (scripts/street/diya.py); the flame and its light are drawn here.
 */
import { AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, ShaderMaterial, Vector3 } from "/vendor/three/three.js";
import { FILM_GLSL, LIGHT_GLSL, OUTPUT_GLSL } from "./light.js";
import { fetchFile, readModel } from "./loader.js";
import { STREET } from "./street-assets.js";

export const MOST = 8;
/** The wall in front of house 14: the middle of its coping, along the way from the first lamp to the last. */
const WALL = { x: -5.45, top: 1.562, from: 36.35, to: 38.95 }, SIZE = 1.35;
const FLAME = [0.0712, 0.058, 0], POWER = 0.03; // where it burns, in the lamp's own axes, and how strong
const TINT = "vec3(1.0, 0.50, 0.15)";

/** Where the lamps stand for a number of people: in the middle of the wall, never closer than hands. */
export function places(count) {
  const n = Math.min(MOST, count), gap = Math.min(0.42, (WALL.to - WALL.from) / Math.max(1, n - 1)), first = (WALL.from + WALL.to) / 2 - (gap * (n - 1)) / 2;
  return Array.from({ length: n }, (_, i) => first + gap * i);
}

const FLICKER = /* glsl */ `
float flicker(float seed, float t) { return 0.90 + 0.07 * sin(t * 9.0 + seed * 17.0) + 0.05 * sin(t * 23.0 + seed * 5.0); }`;

export async function createDiyas({ street, light, direct, haze }) {
  const gltf = await readModel(await fetchFile(STREET.diya)), group = new Group(), made = [];
  const lit = new InstancedBufferAttribute(new Float32Array(MOST), 1), goal = new Float32Array(MOST);
  const sides = Array.from({ length: 6 }, () => new Vector3()), ways = [0, 1, 2].map(() => new Vector3()), tints = [0, 1, 2].map(() => new Vector3());
  const own = { uSides: { value: sides }, uWays: { value: ways }, uTints: { value: tints }, uFlames: { value: Array.from({ length: MOST }, () => new Vector3(0, -50, 0)) }, uBurn: { value: lit.array } };
  const base = { ...(direct ? { DIRECT: 1 } : {}), HAZE_LAMPS: haze, MOST };
  const material = (options) => {
    const m = new ShaderMaterial({ toneMapped: false, ...options, defines: { ...base, ...options.defines }, uniforms: { ...light.uniforms, ...own } });
    made.push(m);
    return m;
  };

  // ---- clay, oil and wick
  const parts = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((node) => {
    if (!node.isMesh) return;
    node.geometry.applyMatrix4(node.matrixWorld);
    const oil = node.userData.part === "Oil", mesh = new InstancedMesh(node.geometry, material({
      side: DoubleSide,
      defines: oil ? { OIL: 1 } : {},
      vertexShader: /* glsl */ `
attribute vec4 color;
attribute float lit;
uniform float uTime;
varying vec3 vAt, vN, vFlame;
varying vec4 vTint;
varying float vLit;
${FLICKER}
void main() {
  mat4 m = modelMatrix * instanceMatrix;
  vec4 at = m * vec4(position, 1.0);
  vAt = at.xyz;
  vN = mat3(m) * normal;
  vFlame = (m * vec4(${FLAME.map((v) => v.toFixed(4)).join(", ")}, 1.0)).xyz;
  vTint = color;
  vLit = lit * flicker(at.z * 0.0 + float(gl_InstanceID), uTime);
  gl_Position = projectionMatrix * viewMatrix * at;
}`,
      fragmentShader: /* glsl */ `
varying vec3 vAt, vN, vFlame;
varying vec4 vTint;
varying float vLit;
uniform vec3 uSides[6], uWays[3], uTints[3];
${LIGHT_GLSL}
${FILM_GLSL}
void main() {
  vec3 n = normalize(gl_FrontFacing ? vN : -vN), eye = normalize(cameraPosition - vAt), s = n * n;
  vec3 light = (s.x * (n.x > 0.0 ? uSides[0] : uSides[1]) + s.y * (n.y > 0.0 ? uSides[2] : uSides[3]) + s.z * (n.z > 0.0 ? uSides[4] : uSides[5])) * vTint.a;
  for (int i = 0; i < 3; i++) light += uTints[i] * max(dot(n, uWays[i]), 0.0);
  vec3 to = vFlame - vAt;
  float d2 = dot(to, to) + 2e-5;
  float own = ${POWER.toFixed(4)} * vLit / d2;
  light += ${TINT} * own * (max(dot(n, to) * inversesqrt(d2), 0.0) + 0.05);
  vec3 c = vTint.rgb * light;
#ifdef OIL
  vec3 h = normalize(normalize(to) + eye);
  c += ${TINT} * own * pow(max(dot(n, h), 0.0), 240.0) * 6.0 + skyAt(reflect(-eye, n)) * 0.05;
#endif
  gl_FragColor = vec4(through(c, vAt), 1.0);
  ${OUTPUT_GLSL}
}`,
    }), MOST);
    mesh.geometry.setAttribute("lit", lit);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    mesh.count = 0;
    parts.push(mesh);
    group.add(mesh);
    node.material.dispose();
  });

  // ---- the flames: they turn to the camera, and are wider than they are, for the light around them
  const quad = new BufferGeometry();
  quad.setAttribute("position", new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0]), 3));
  quad.setIndex([0, 1, 2, 1, 3, 2]);
  quad.setAttribute("lit", lit);
  const flames = new InstancedMesh(quad, material({
    transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
    vertexShader: /* glsl */ `
attribute float lit;
varying vec2 vOn;
varying float vLit, vSeed;
void main() {
  vec3 at = (modelMatrix * instanceMatrix * vec4(${FLAME[0]}, ${FLAME[1] - 0.012}, 0.0, 1.0)).xyz;
  vec3 way = normalize(vec3(cameraPosition.x - at.x, 0.0, cameraPosition.z - at.z)), side = vec3(way.z, 0.0, -way.x);
  vOn = vec2(position.x * 0.12, position.y * 0.26 - 0.09);
  at += (side * vOn.x + vec3(0.0, vOn.y, 0.0)) * ${SIZE.toFixed(2)} + way * 0.01;
  vLit = lit;
  vSeed = float(gl_InstanceID);
  gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
}`,
    fragmentShader: /* glsl */ `
varying vec2 vOn;
varying float vLit, vSeed;
uniform float uTime, uExposure;
${FILM_GLSL}
${FLICKER}
void main() {
  float power = flicker(vSeed, uTime) * vLit, tall = 0.052 * (0.9 + 0.1 * power) * (0.3 + 0.7 * vLit);
  float y = vOn.y / tall, bend = (sin(uTime * 2.7 + vSeed * 3.0) + 0.5 * sin(uTime * 6.1 + vSeed)) * 0.0028;
  float x = vOn.x - bend * max(y, 0.0) * max(y, 0.0);
  float wide = 0.0215 * pow(clamp(y, 0.0, 1.0), 0.45) * pow(clamp(1.0 - y, 0.0, 1.0), 0.75);
  float d = abs(x) / max(wide, 1e-4), body = smoothstep(1.0, 0.45, d) * step(0.0, y) * step(y, 1.0);
  float core = smoothstep(0.8, 0.1, d) * smoothstep(0.10, 0.34, y);
  vec3 c = mix(vec3(5.0, 1.25, 0.12), vec3(15.0, 8.2, 2.3), core) * body;
  c += vec3(0.05, 0.16, 0.9) * body * smoothstep(0.26, 0.02, y); // blue where it starts
  float far = length(vec2(x, vOn.y - 0.022));
  c += vec3(1.0, 0.42, 0.11) * (0.10 * exp(-far * 46.0) + 0.35 * exp(-far * 120.0)) * smoothstep(0.12, 0.06, abs(vOn.x)) * smoothstep(0.17, 0.09, abs(vOn.y - 0.03));
  gl_FragColor = vec4(c * power, 1.0);
#ifdef DIRECT
  gl_FragColor.rgb = max(film(gl_FragColor.rgb) - film(vec3(0.0)), 0.0);
#endif
}`,
  }), MOST);
  flames.frustumCulled = false;
  flames.renderOrder = 9;
  flames.count = 0;
  group.add(flames);

  // ---- their light on the top of the wall
  const { x, top, from, to } = WALL, ends = [from - 0.6, to + 0.4], pool = new BufferGeometry();
  pool.setAttribute("position", new BufferAttribute(new Float32Array([x - 0.14, top + 0.002, -ends[0], x + 0.14, top + 0.002, -ends[0], x - 0.14, top + 0.002, -ends[1], x + 0.14, top + 0.002, -ends[1]]), 3));
  pool.setIndex([0, 1, 2, 1, 3, 2]);
  const glow = new Mesh(pool, material({
    transparent: true, depthWrite: false, blending: AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: "varying vec3 vAt;\nvoid main() {\n  vAt = position;\n  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);\n}",
    fragmentShader: /* glsl */ `
varying vec3 vAt;
uniform vec3 uFlames[MOST];
uniform float uBurn[MOST], uExposure;
${FILM_GLSL}
void main() {
  float sum = 0.0;
  for (int i = 0; i < MOST; i++) {
    vec3 to = uFlames[i] - vAt;
    float d2 = dot(to, to);
    sum += uBurn[i] * to.y * inversesqrt(d2) / d2;
  }
  gl_FragColor = vec4(${TINT} * vec3(0.33, 0.31, 0.27) * sum * ${POWER.toFixed(4)}, 1.0);
#ifdef DIRECT
  gl_FragColor.rgb = max(film(gl_FragColor.rgb) - film(vec3(0.0)), 0.0);
#endif
}`,
  }));
  glow.frustumCulled = false;
  glow.renderOrder = 8;
  group.add(glow);

  const m = new Matrix4(), middle = new Vector3(x + 0.1, top + 0.05, -(from + to) / 2), flame = new Vector3();
  return {
    group,
    middle,
    /** One lamp for each entry; `accepted` ones burn. null while nobody knows. */
    set(contacts) {
      const list = contacts ?? [], at = places(Math.max(1, list.length)), shown = contacts ? at.length : 0;
      at.forEach((y, i) => {
        const turn = 0.12 * Math.sin(i * 7.3); // set down by hand; the spout points at the road
        m.makeRotationY(turn).scale(flame.setScalar(SIZE)).setPosition(x + 0.012 * Math.sin(i * 4.1), top, -y);
        for (const mesh of [...parts, flames]) mesh.setMatrixAt(i, m);
        own.uFlames.value[i].set(...FLAME).applyMatrix4(m);
        goal[i] = list[i]?.accepted ? 1 : 0;
      });
      for (let i = shown; i < MOST; i += 1) goal[i] = lit.array[i] = 0;
      for (const mesh of [...parts, flames]) {
        mesh.count = shown;
        mesh.instanceMatrix.needsUpdate = true;
      }
      group.visible = shown > 0;
    },
    /** Another hour, or lamps switched on and off nearby. */
    relight() {
      street.lightAt(middle, sides, ways, tints);
    },
    update(dt) {
      if (!group.visible) return;
      let moved = false;
      for (let i = 0; i < MOST; i += 1) {
        const next = lit.array[i] + (goal[i] - lit.array[i]) * (dt ? 1 - Math.exp(-dt * 2.2) : 1);
        moved ||= Math.abs(next - lit.array[i]) > 1e-4;
        lit.array[i] = next;
      }
      lit.needsUpdate = moved || lit.version === 0;
    },
    dispose() {
      for (const mesh of [...parts, flames]) {
        mesh.geometry.dispose();
        mesh.dispose();
      }
      pool.dispose();
      for (const one of made) one.dispose();
      group.removeFromParent();
    },
  };
}
