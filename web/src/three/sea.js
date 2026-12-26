/**
 * The sea: waves that move the surface (and the boats, with the same numbers), small ripples from a noise
 * picture, the sky mirrored in it, long lamp reflections, shallow water and foam where it meets the land.
 */
import {
  BufferAttribute, BufferGeometry, Color, HalfFloatType, LinearFilter, Matrix4, Mesh, OrthographicCamera, PerspectiveCamera, Plane, ShaderMaterial, UnsignedByteType, Vector2, Vector3, Vector4, WebGLRenderTarget,
} from "/vendor/three/three.js";
import { LAMPS, SKY_GLSL } from "./air.js";

// direction (turned to the wind), wavelength in metres, height in metres
const WAVES = [
  [0.0, 11.0, 0.062],
  [0.55, 7.1, 0.041],
  [-0.62, 5.2, 0.032],
  [1.15, 3.3, 0.018],
  [-1.3, 2.3, 0.011],
];
const G = 9.81;
/** Rings from a touch that can be on the water at once. */
const RINGS = 6;
const clearColour = new Color();
/** Calmer inside the harbour than out at sea. */
const shelter = (x, z) => {
  const t = Math.max(0, Math.min(1, (Math.hypot(x, z - 2) - 7) / 40));
  return 0.55 + 0.65 * t * t * (3 - 2 * t);
};

export function createSea(air, { lines = 120, mirror = 0 } = {}) {
  const waves = { value: WAVES.map(() => new Vector4()) };
  const swell = { value: 1 };
  /** The waves turn with the wind; the vertex shader and `surface` below read the same list. */
  function steer() {
    const wind = air.uniforms.uWind.value;
    const base = Math.atan2(wind.y, wind.x);
    WAVES.forEach(([turn, length, height], i) => waves.value[i].set(Math.cos(base + turn), Math.sin(base + turn), (2 * Math.PI) / length, height));
    swell.value = 0.45 + air.uniforms.uBreeze.value * 0.95;
  }
  steer();

  // A fan of rings in front of the camera: fine close by, coarse at the horizon.
  const around = Math.round(lines * 1.15), half = 1.45;
  const position = new Float32Array((lines + 1) * (around + 1) * 3), index = new Uint32Array(lines * around * 6);
  for (let i = 0, o = 0; i <= lines; i += 1) {
    const r = 1.1 * (Math.exp((6.1 * i) / lines) - 1);
    for (let j = 0; j <= around; j += 1, o += 3) {
      const a = -half + (2 * half * j) / around;
      position[o] = Math.sin(a) * r;
      position[o + 2] = -Math.cos(a) * r;
    }
  }
  for (let i = 0, o = 0; i < lines; i += 1) {
    for (let j = 0; j < around; j += 1, o += 6) {
      const a = i * (around + 1) + j, b = a + around + 1;
      index.set([a, a + 1, b, a + 1, b + 1, b], o);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setIndex(new BufferAttribute(index, 1));

  const uniforms = {
    ...air.uniforms,
    uWaves: waves,
    uSwell: swell,
    uGround: { value: null },
    uGroundBox: { value: new Vector4(0, 0, 1, 1) },
    uMirror: { value: null },
    uMirrorMatrix: { value: new Matrix4() },
    uSize: { value: new Vector2(1, 1) },
    uFog: { value: 0.004 },
    uRings: { value: Array.from({ length: RINGS }, () => new Vector4(0, 0, 99, 0)) }, // x, z, age in seconds, strength
  };
  let ring = 0;
  const material = new ShaderMaterial({
    uniforms,
    transparent: true,
    defines: { LAMPS, RINGS, ...(mirror ? { MIRROR: 1 } : {}) },
    vertexShader: /* glsl */ `
uniform vec4 uWaves[5];
uniform float uTime, uSwell, uTide;
varying vec3 vAt;
varying vec2 vRest;
varying float vCalm;
#ifdef MIRROR
uniform mat4 uMirrorMatrix;
varying vec4 vMirror;
#endif
void main() {
  vec3 p = (modelMatrix * vec4(position, 1.0)).xyz;
  vRest = p.xz;
  float far = distance(p.xz, cameraPosition.xz);
  float t = clamp((length(p.xz - vec2(0.0, 2.0)) - 7.0) / 40.0, 0.0, 1.0);
  vCalm = uSwell * (0.55 + 0.65 * t * t * (3.0 - 2.0 * t));
  float size = vCalm * (1.0 - smoothstep(60.0, 170.0, far));
  for (int i = 0; i < 5; i++) {
    vec4 w = uWaves[i];
    float a = w.z * dot(w.xy, p.xz) - sqrt(9.81 * w.z) * uTime;
    p.y += w.w * size * sin(a);
    p.xz += w.xy * w.w * size * 0.7 * cos(a);
  }
  p.y += uTide;
  vAt = p;
  #ifdef MIRROR
  vMirror = uMirrorMatrix * vec4(p.x, uTide, p.z, 1.0);
  #endif
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
    fragmentShader: /* glsl */ `
varying vec3 vAt;
varying vec2 vRest;
varying float vCalm;
uniform vec4 uWaves[5];
uniform vec4 uLamps[LAMPS];
uniform vec4 uGroundBox;
uniform vec4 uRings[RINGS];
uniform vec3 uKey, uKeyColour, uDeep, uShallow, uLampColour, uMoon;
uniform vec2 uWind;
uniform float uTime, uTide, uBreeze, uNight, uRain, uFog, uCloudy;
uniform sampler2D uNoise, uGround;
#ifdef MIRROR
uniform sampler2D uMirror;
varying vec4 vMirror;
#endif
${SKY_GLSL}
void main() {
  vec3 toEye = cameraPosition - vAt;
  float far = length(toEye);
  vec3 v = toEye / far;
  vec3 n = vec3(0.0, 1.0, 0.0);
  float big = vCalm * (1.0 - smoothstep(60.0, 170.0, far));
  for (int i = 0; i < 5; i++) {
    vec4 w = uWaves[i];
    float a = w.z * dot(w.xy, vRest) - sqrt(9.81 * w.z) * uTime;
    n.xz -= w.xy * w.z * w.w * big * cos(a);
  }
  // ripples: three sizes of the same picture, moving apart
  vec2 drift = uWind * uTime;
  vec4 r1 = texture2D(uNoise, vRest * 0.115 + drift * 0.021);
  vec4 r2 = texture2D(uNoise, vRest.yx * 0.31 - drift.yx * 0.036 + 0.37);
  vec4 r3 = texture2D(uNoise, vRest * 0.019 + drift * 0.004);
  vec2 ripple = (r1.xy + r2.xy * 0.8 - 0.9) * 2.0;
  float small = (0.055 + 0.07 * min(uBreeze, 1.5) + 0.12 * uRain) * mix(1.0, 0.35, smoothstep(20.0, 150.0, far));
  n.xz += ripple * small + (r3.xy - 0.5) * 0.05 * uBreeze;
  for (int i = 0; i < RINGS; i++) {
    vec4 k = uRings[i];
    if (k.w < 0.004) continue;
    vec2 away = vAt.xz - k.xy;
    float d = length(away), out1 = (d - k.z * 1.35) * 2.6;
    n.xz -= away / max(d, 0.05) * cos(out1 * 3.4) * exp(-out1 * out1) * k.w;
  }
  n = normalize(n);

  // how deep it is here
  vec2 g = (vAt.xz - uGroundBox.xy) / uGroundBox.zw;
  float ground = g.x > 0.0 && g.x < 1.0 && g.y > 0.0 && g.y < 1.0 ? texture2D(uGround, g).r * 3.0 - 2.0 : -2.0;
  float deep = uTide - ground;

  float see = max(dot(n, v), 0.0);
  float fresnel = 0.022 + 0.978 * pow(1.0 - see, 5.0);
  vec3 r = reflect(-v, n);
  r.y = abs(r.y) + 0.015;
  vec3 mirrored = skyAt(normalize(r)) * 0.97;
  #ifdef MIRROR
  vec2 uv = vMirror.xy / vMirror.w + n.xz * vec2(0.09, 0.16) / (1.0 + far * 0.02);
  vec4 seen = texture2D(uMirror, clamp(uv, 0.002, 0.998));
  mirrored = mix(mirrored, seen.rgb, seen.a);
  fresnel = max(fresnel, 0.16 * seen.a);
  #endif
  vec3 body = mix(uShallow, uDeep, 1.0 - exp(-max(deep, 0.0) * 0.95));
  float key = max(dot(n, uKey), 0.0);
  body *= 0.72 + 0.12 * dot(uKeyColour, vec3(0.333)) * key;
  body += uShallow * 0.35 * max(0.0, n.x * uKey.x + n.z * uKey.z) * (1.0 - uNight * 0.6);
  vec3 c = mix(body, mirrored, fresnel);

  // glitter from the sun or the moon
  float spec = max(dot(r, uKey), 0.0);
  c += uKeyColour * (pow(spec, 420.0) * 1.6 + pow(spec, 60.0) * 0.05) * (1.0 - uCloudy * 0.75);
  // lamps drawn long by the ripples
  float shine = 0.0;
  for (int i = 0; i < LAMPS; i++) {
    vec3 to = uLamps[i].xyz - vAt;
    float d = length(to) + 0.001;
    float s = max(dot(r, to / d), 0.0);
    shine += uLamps[i].w * (pow(s, 260.0) * 1.3 + pow(s, 30.0) * 0.025) / (1.0 + d * 0.24);
  }
  shine *= 0.12 + 0.88 * uNight; // by day the sky drowns it
  c += uLampColour * shine / (1.0 + shine * 1.7);

  // foam along the shore, and rain rings as noise
  float lap = sin(uTime * 0.9 + r3.b * 9.0 + vRest.x * 0.4) * 0.05;
  float rim = smoothstep(0.34, 0.0, deep + lap) * smoothstep(0.34, 0.6, r2.b * 0.6 + r1.b * 0.55 + smoothstep(0.1, -0.04, deep + lap) * 0.4);
  vec3 white = mix(uHorizon, vec3(max(uHorizon.r, max(uHorizon.g, uHorizon.b))), 0.5) * mix(1.0, 0.8, uNight);
  c = mix(c, white, rim * 0.75);
  c += white * uRain * step(0.86, r2.a) * 0.08;

  float alpha = mix(0.5, 1.0, smoothstep(0.02, 0.95, deep));
  alpha = max(alpha, max(rim, fresnel));
  gl_FragColor = vec4(c, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  vec3 haze = skyAt(vec3(-v.x, 0.012, -v.z));
  gl_FragColor.rgb = mix(gl_FragColor.rgb, linearToOutputTexel(vec4(haze, 1.0)).rgb, 1.0 - exp(-uFog * uFog * far * far));
}`,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;

  const target = mirror ? new WebGLRenderTarget(mirror, mirror, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, samples: 0 }) : null;
  const eye = new PerspectiveCamera();
  const v1 = new Vector3(), v2 = new Vector3(), plane = new Plane(), clip = new Vector4(), q = new Vector4();
  if (target) uniforms.uMirror.value = target.texture;

  return {
    mesh,
    steer,
    uniforms,
    /** Height of the water at a place, and its slope: what makes boats ride the same waves. */
    surface(x, z, out) {
      const time = air.uniforms.uTime.value, size = swell.value * shelter(x, z);
      let y = air.uniforms.uTide.value, sx = 0, sz = 0;
      for (const w of waves.value) {
        const a = w.z * (w.x * x + w.y * z) - Math.sqrt(G * w.z) * time;
        y += w.w * size * Math.sin(a);
        const slope = w.w * size * w.z * Math.cos(a);
        sx += w.x * slope;
        sz += w.y * slope;
      }
      out.y = y;
      out.sx = sx;
      out.sz = sz;
      return out;
    },
    /** Rings that spread from a touch. */
    touch(x, z, strength = 0.2) {
      uniforms.uRings.value[ring].set(x, z, 0, strength);
      ring = (ring + 1) % RINGS;
    },
    settle(dt) {
      for (const k of uniforms.uRings.value) {
        k.z += dt;
        k.w *= Math.exp(-dt * 1.25);
      }
    },
    /** Keeps the fan of water in front of the camera. */
    follow(camera) {
      camera.getWorldDirection(v1);
      mesh.rotation.y = Math.atan2(-v1.x, -v1.z);
      const back = 2.5 + camera.position.y * 0.35;
      const flat = Math.hypot(v1.x, v1.z) || 1;
      mesh.position.set(camera.position.x - (v1.x / flat) * back, 0, camera.position.z - (v1.z / flat) * back);
      mesh.updateMatrixWorld();
    },
    /** Looks at the land from straight above once, so the water knows how deep it is. */
    sound(renderer, scene, land, box) {
      const camera = new OrthographicCamera(box.min.x, box.max.x, -box.min.z, -box.max.z, 0.1, 60);
      camera.position.set(0, 40, 0);
      camera.up.set(0, 0, -1);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      const depth = new WebGLRenderTarget(256, 256, { type: UnsignedByteType, minFilter: LinearFilter, magFilter: LinearFilter });
      const height = new ShaderMaterial({
        toneMapped: false,
        vertexShader: "varying float vY; void main() { vec4 p = modelMatrix * vec4(position, 1.0); vY = p.y; gl_Position = projectionMatrix * viewMatrix * p; }",
        fragmentShader: "varying float vY; void main() { gl_FragColor = vec4(vec3(clamp((vY + 2.0) / 3.0, 0.0, 1.0)), 1.0); }",
      });
      const hidden = [];
      scene.traverse((o) => {
        if ((o.isMesh || o.isPoints) && !land.includes(o) && o.visible) hidden.push(o);
      });
      for (const o of hidden) o.visible = false;
      const alpha = renderer.getClearAlpha();
      renderer.getClearColor(clearColour);
      const before = scene.overrideMaterial, fog = scene.fog, background = scene.background;
      scene.overrideMaterial = height;
      scene.fog = scene.background = null;
      renderer.setRenderTarget(depth);
      renderer.setClearColor(0x000000, 1);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.setClearColor(clearColour, alpha);
      scene.overrideMaterial = before;
      scene.fog = fog;
      scene.background = background;
      for (const o of hidden) o.visible = true;
      height.dispose();
      uniforms.uGround.value = depth.texture;
      // the picture's y runs from far (−z) at the top to near at the bottom; the shader reads bottom up
      uniforms.uGroundBox.value.set(box.min.x, box.max.z, box.max.x - box.min.x, box.min.z - box.max.z);
      this.ground = depth;
    },
    /** Draws the harbour upside down into a small picture for the water to show. */
    reflect(renderer, scene, camera, hide) {
      if (!target) return;
      const level = air.uniforms.uTide.value;
      eye.copy(camera, false);
      v1.setFromMatrixPosition(camera.matrixWorld);
      camera.getWorldDirection(v2);
      eye.position.set(v1.x, 2 * level - v1.y, v1.z);
      eye.up.set(0, 1, 0);
      eye.lookAt(v1.x + v2.x, 2 * level - v1.y - v2.y, v1.z + v2.z);
      eye.projectionMatrix.copy(camera.projectionMatrix);
      eye.projectionMatrix.elements[9] *= -1; // the mirror picture is upside down, so a shifted view shifts the other way
      eye.updateMatrixWorld();
      uniforms.uMirrorMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);
      // cut off everything under the water (Lengyel, oblique near plane)
      plane.setFromNormalAndCoplanarPoint(v2.set(0, 1, 0), v1.set(0, level + 0.02, 0)).applyMatrix4(eye.matrixWorldInverse);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const m = eye.projectionMatrix.elements;
      q.set((Math.sign(clip.x) + m[8]) / m[0], (Math.sign(clip.y) + m[9]) / m[5], -1, (1 + m[10]) / m[14]);
      clip.multiplyScalar(2 / clip.dot(q));
      m[2] = clip.x;
      m[6] = clip.y;
      m[10] = clip.z + 1;
      m[14] = clip.w;
      eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
      for (const o of hide) o.visible = false;
      mesh.visible = false;
      const shadows = renderer.shadowMap.autoUpdate, alpha = renderer.getClearAlpha();
      renderer.shadowMap.autoUpdate = false;
      renderer.getClearColor(clearColour);
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, eye);
      renderer.setRenderTarget(null);
      renderer.setClearColor(clearColour, alpha);
      renderer.shadowMap.autoUpdate = shadows;
      mesh.visible = true;
      for (const o of hide) o.visible = true;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      target?.dispose();
      this.ground?.dispose();
    },
  };
}
