/** The sky: a dome with sun, moon and stars, modelled clouds that drift with the wind, and rain. */
import {
  BackSide, BufferAttribute, BufferGeometry, CustomBlending, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, OneFactor, OneMinusSrcColorFactor, Quaternion, ShaderMaterial, SphereGeometry, Vector3,
} from "/vendor/three/three.js";
import { SKY_GLSL } from "./air.js";

export function createDome(air) {
  const material = new ShaderMaterial({
    uniforms: air.uniforms,
    side: BackSide,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
    vertexShader: /* glsl */ `
varying vec3 vWay;
void main() {
  vWay = position;
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
}`,
    fragmentShader: /* glsl */ `
varying vec3 vWay;
uniform vec3 uMoon, uKeyColour;
uniform vec2 uMoonLit, uWind;
uniform float uNight, uCloudy, uTime;
uniform sampler2D uNoise;
${SKY_GLSL}
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
void main() {
  vec3 d = normalize(vWay);
  vec3 c = skyAt(d);
  float up = max(d.y, 0.0);
  // stars: one possible star in each small cell of the sky
  if (uNight > 0.02) {
    vec3 p = d * 82.0, cell = floor(p), off = fract(p) - 0.5;
    float chance = hash(cell);
    float twinkle = 0.75 + 0.25 * sin(uTime * (0.6 + chance * 1.3) + chance * 400.0);
    float star = smoothstep(0.17, 0.02, length(off - 0.3 * (vec3(hash(cell + 3.0), hash(cell + 7.0), hash(cell + 11.0)) - 0.5))) * step(0.93, chance) * twinkle;
    c += vec3(0.95, 0.97, 1.0) * star * uNight * smoothstep(0.02, 0.3, up) * (0.55 + 0.9 * pow(hash(cell + 19.0), 3.0)) * (1.0 - uCloudy * 0.8);
  }
  // the moon with tonight's real phase
  vec3 side = normalize(cross(uMoon, vec3(0.0, 1.0, 0.0)));
  vec3 top = cross(side, uMoon);
  vec2 m = vec2(dot(d, side), dot(d, top)) / 0.034;
  float r2 = dot(m, m), front = step(0.0, dot(d, uMoon));
  float seen = front * smoothstep(-0.02, 0.05, uMoon.y) * (1.0 - uCloudy * 0.7);
  if (r2 < 1.0) {
    float z = sqrt(1.0 - r2), k = uMoonLit.x * 2.0 - 1.0;
    float light = smoothstep(-0.08, 0.16, dot(vec3(m, z), vec3(uMoonLit.y * sqrt(max(0.0, 1.0 - k * k)), 0.0, k)));
    float seas = 0.86 + 0.24 * texture2D(uNoise, m * 0.19 + 0.3).b;
    c = mix(c, mix(c * 1.12, vec3(0.98, 0.95, 0.86) * seas, light), seen * smoothstep(1.0, 0.93, r2) * mix(0.42, 1.0, uNight));
  }
  c += vec3(0.42, 0.5, 0.6) * exp(-r2 * 0.055) * 0.2 * seen * uNight * uMoonLit.x;
  // the sun
  float s = dot(d, uSun);
  c = mix(c, vec3(1.0, 0.985, 0.93), smoothstep(0.99935, 0.9996, s) * (1.0 - uCloudy * 0.8) * smoothstep(-0.05, 0.0, uSun.y));
  // thin high cloud
  vec2 q = d.xz / (up + 0.16) * 0.11 + uWind * uTime * 0.0006;
  float thin = texture2D(uNoise, q).b * 0.62 + texture2D(uNoise, q * 2.7 + 0.4).b * 0.38;
  float amount = smoothstep(0.78 - 0.55 * uCloudy, 1.05 - 0.4 * uCloudy, thin) * smoothstep(0.02, 0.24, up);
  vec3 lit = mix(uHorizon, vec3(max(uHorizon.r, max(uHorizon.g, uHorizon.b))), 0.35) * (1.02 + 0.5 * pow(max(s, 0.0), 6.0)) + uKeyColour * 0.012;
  c = mix(c, lit, amount * 0.62);
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`,
  });
  const dome = new Mesh(new SphereGeometry(400, 32, 24), material);
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  dome.matrixAutoUpdate = false;
  return dome;
}

/** Modelled clouds. `shapes` are geometries in metres; the cloud cover decides how many are up. */
export function createClouds(air, shapes, count = 9) {
  const uniforms = air.uniforms;
  const material = new ShaderMaterial({
    uniforms,
    toneMapped: false,
    vertexShader: /* glsl */ `
varying vec3 vN, vAt;
void main() {
  vec4 at = instanceMatrix * vec4(position, 1.0);
  vAt = (modelMatrix * at).xyz;
  vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
}`,
    fragmentShader: /* glsl */ `
varying vec3 vN, vAt;
uniform vec3 uKey, uKeyColour;
uniform float uCloudy, uNight;
${SKY_GLSL}
void main() {
  vec3 way = normalize(vAt - cameraPosition), n = normalize(vN);
  vec3 behind = skyAt(way);
  float key = max(max(uKeyColour.r, uKeyColour.g), uKeyColour.b);
  float bright = max(max(uHorizon.r, uHorizon.g), uHorizon.b);
  vec3 lit = mix(uHorizon, vec3(bright), 0.4) * 1.05 + uKeyColour / max(key, 0.001) * min(key, 3.0) * 0.055;
  vec3 shade = mix(uMiddle, uHorizon, 0.45) * (0.94 - 0.2 * max(uCloudy - 0.5, 0.0));
  float facing = dot(n, uKey) * 0.5 + 0.5;
  vec3 c = mix(shade, lit, smoothstep(0.25, 0.85, facing * 0.65 + (n.y * 0.5 + 0.5) * 0.35));
  float body = smoothstep(0.08, 0.6, abs(dot(n, way)));
  gl_FragColor = vec4(mix(behind, c, body * mix(0.94, 0.3, uNight)), 1.0);
  #include <colorspace_fragment>
}`,
  });
  let seed = 77;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const kinds = shapes.map((shape) => {
    const mesh = new InstancedMesh(shape, material, count);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.renderOrder = -5;
    return mesh;
  });
  const puffs = Array.from({ length: count * kinds.length }, (_, i) => ({
    mesh: i % kinds.length, slot: Math.floor(i / kinds.length), x: -260 + (520 * (i + random() * 0.8)) / (count * kinds.length), y: 46 + random() * 74, z: -240 - random() * 110, size: 4.5 + random() * 7, speed: 0.6 + random() * 0.6, order: random(),
  }));
  const matrix = new Matrix4(), at = new Vector3(), size = new Vector3(), still = new Quaternion();
  return {
    meshes: kinds,
    update() {
      const share = 0.35 + uniforms.uCloudy.value * 0.9;
      const drift = uniforms.uTime.value * (0.25 + uniforms.uBreeze.value) * Math.sign(uniforms.uWind.value.x || 1);
      for (const p of puffs) {
        const x = ((((p.x + drift * p.speed + 260) % 520) + 520) % 520) - 260;
        const edge = Math.min(1, (260 - Math.abs(x)) / 40); // grows in and out at the far sides
        const s = p.order < share ? p.size * Math.max(0.001, edge) : 0.0001;
        kinds[p.mesh].setMatrixAt(p.slot, matrix.compose(at.set(x, p.y, p.z), still, size.set(s, s * 0.8, s)));
      }
      for (const mesh of kinds) mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Rain around the camera: thin streaks that fall with the wind. Only drawn while it rains. */
export function createRain(air, count) {
  const geometry = new BufferGeometry();
  const corners = new Float32Array(count * 4 * 3), seeds = new Float32Array(count * 4 * 3), index = new Uint32Array(count * 6);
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
    uniforms: air.uniforms,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    vertexShader: /* glsl */ `
attribute vec3 seed;
uniform float uTime, uRain, uBreeze;
uniform vec2 uWind;
varying float vFade;
void main() {
  vec3 box = vec3(24.0, 13.0, 24.0);
  vec3 fall = vec3(uWind.x * uBreeze * 2.2, -11.0 - seed.x * 3.0, uWind.y * uBreeze * 2.2);
  vec3 p = mod(seed * box + fall * uTime - cameraPosition, box) - box * 0.5 + cameraPosition;
  vec3 along = normalize(fall) * (0.2 + 0.2 * seed.y);
  vec3 toEye = normalize(cameraPosition - p);
  vec3 across = normalize(cross(along, toEye)) * 0.0055;
  p += along * position.y + across * position.x;
  float d = distance(cameraPosition, p);
  vFade = smoothstep(12.0, 9.0, d) * smoothstep(2.4, 5.0, d) * step(seed.z, uRain * 0.85 + 0.15) * step(0.001, uRain);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
    fragmentShader: /* glsl */ `
varying float vFade;
uniform vec3 uHorizon;
void main() {
  if (vFade < 0.01) discard;
  gl_FragColor = vec4(uHorizon * 1.15 + 0.08, vFade * 0.42);
  #include <colorspace_fragment>
}`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  return mesh;
}

/** Soft round light around every flame: one draw call for all of them. */
export function createGlows(air, count) {
  const geometry = new InstancedBufferGeometry();
  geometry.instanceCount = count;
  const at = new InstancedBufferAttribute(new Float32Array(count * 4), 4); // position, size
  const tint = new InstancedBufferAttribute(new Float32Array(count * 4), 4); // colour, strength
  at.setUsage(DynamicDrawUsage);
  tint.setUsage(DynamicDrawUsage);
  geometry.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3));
  geometry.setAttribute("at", at);
  geometry.setAttribute("tint", tint);
  geometry.setIndex([0, 1, 2, 1, 3, 2]);
  const material = new ShaderMaterial({
    uniforms: air.uniforms,
    transparent: true,
    depthWrite: false,
    blending: CustomBlending, // like two films shown on one screen: overlapping lights never burn out
    blendSrc: OneFactor,
    blendDst: OneMinusSrcColorFactor,
    toneMapped: false,
    vertexShader: /* glsl */ `
attribute vec4 at, tint;
varying vec2 vUv;
varying vec4 vTint;
void main() {
  vUv = position.xy;
  vTint = tint;
  vec4 p = viewMatrix * vec4(at.xyz, 1.0);
  float far = length(p.xyz);
  vTint.a *= mix(0.3, 1.0, smoothstep(1.5, 9.0, far)); // close by, the lamp itself is bright enough
  p.xyz += normalize(-p.xyz) * min(0.35, far * 0.1);
  p.xy += position.xy * at.w * step(0.001, tint.w);
  gl_Position = projectionMatrix * p;
}`,
    fragmentShader: /* glsl */ `
varying vec2 vUv;
varying vec4 vTint;
void main() {
  float r = dot(vUv, vUv);
  if (r > 1.0) discard;
  float a = (exp(-r * 5.5) * 0.45 + exp(-r * 60.0) * 0.55) * (1.0 - r);
  gl_FragColor = vec4(vTint.rgb * a * vTint.w, 1.0);
  #include <colorspace_fragment>
}`,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 15;
  return {
    mesh,
    set(i, x, y, z, size, r, g, b, strength) {
      at.setXYZW(i, x, y, z, size);
      tint.setXYZW(i, r, g, b, strength);
    },
    commit() {
      at.needsUpdate = tint.needsUpdate = true;
    },
  };
}
