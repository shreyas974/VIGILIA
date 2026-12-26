/**
 * The light at the place where a pet stands, and its shadow.
 *
 * Blender stored how much light of each kind reaches many places along the way, from six sides. From it
 * come three lights with a direction (the nearest lamp of each row and the sun) and the soft rest. Each of
 * the three gets a small picture of the pet as seen from the lamp: whatever is further away than the pet
 * is in its shadow, on the pet itself and on the road.
 */
import { DepthTexture, LinearFilter, NearestFilter, OrthographicCamera, ShaderMaterial, SkinnedMesh, UnsignedIntType, Vector3, Vector4, Matrix4, WebGLRenderTarget } from "/vendor/three/three.js";

const LAYER = 1, HALF = 0.66, DEPTH = 1.6;

/** For the corners of the pet's mesh: how much of each of the three lights gets there. */
export const SHADE_GLSL = /* glsl */ `
uniform sampler2D uShadeMap;
uniform mat4 uShadeTo[3];
uniform vec3 uShadeOn;
float keyOpen(int i, vec3 at, float wide) {
  if (uShadeOn[i] < 0.5) return 1.0;
  vec3 p = (uShadeTo[i] * vec4(at, 1.0)).xyz;
  if (abs(p.x) > 0.985 || abs(p.y) > 0.985) return 1.0;
  vec2 q = vec2((float(i) + p.x * 0.5 + 0.5) / 3.0, p.y * 0.5 + 0.5);
  float sum = 0.0;
  for (int k = 0; k < 8; k++) {
    float t = float(k) * 2.3999632 + 0.4, r = sqrt((float(k) + 0.5) / 8.0) * wide;
    float seen = textureLod(uShadeMap, q + vec2(cos(t) / 3.0, sin(t)) * r, 0.0).r;
    sum += smoothstep(-0.0015, 0.0045, (seen - (p.z * 0.5 + 0.5)) + 0.004);
  }
  return sum / 8.0;
}
vec3 keysOpen(vec3 at) { return vec3(keyOpen(0, at, 0.011), keyOpen(1, at, 0.011), keyOpen(2, at, 0.006)); }
`;

/** For the ground: the shadow of the pet, soft where the pet is high above it, and the dark under its paws. */
export const GROUND_SHADE_GLSL = /* glsl */ `
uniform sampler2D uShadeMap;
uniform mat4 uShadeTo[3];
uniform vec3 uShadeOn, uGlowAt, uGlowTint;
uniform vec4 uShadeNear, uBlob[BLOBS];
float petShadow(int i, vec3 at, float lamp) {
  if (uShadeOn[i] < 0.5) return 1.0;
  vec3 p = (uShadeTo[i] * vec4(at, 1.0)).xyz;
  if (abs(p.x) > 0.97 || abs(p.y) > 0.97) return 1.0;
  vec2 q = vec2((float(i) + p.x * 0.5 + 0.5) / 3.0, p.y * 0.5 + 0.5);
  float mine = p.z * 0.5 + 0.5, turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
  float near = 0.0, count = 0.0;
  for (int k = 0; k < 6; k++) {
    float t = float(k) * 2.3999632 + turn, r = sqrt((float(k) + 0.5) / 6.0) * 0.035;
    float seen = textureLod(uShadeMap, q + vec2(cos(t) / 3.0, sin(t)) * r, 0.0).r;
    if (seen < mine - 0.002) { near += seen; count += 1.0; }
  }
  if (count < 0.5) return 1.0;
  float wide = clamp((mine - near / count) * ${(DEPTH * 2).toFixed(2)} * lamp / ${(HALF * 2).toFixed(2)}, 0.0022, 0.045), sum = 0.0;
  for (int k = 0; k < 12; k++) {
    float t = float(k) * 2.3999632 + turn, r = sqrt((float(k) + 0.5) / 12.0) * wide;
    sum += step(mine - 0.002, textureLod(uShadeMap, q + vec2(cos(t) / 3.0, sin(t)) * r, 0.0).r);
  }
  return sum / 12.0;
}
// How much of the sky the pet hides from a point of the ground: its body and paws as balls.
float petOver(vec3 at, vec3 n) {
  float hide = 1.0;
  for (int i = 0; i < BLOBS; i++) {
    vec3 to = uBlob[i].xyz - at;
    float d2 = dot(to, to), r = uBlob[i].w;
    hide *= 1.0 - clamp(max(dot(n, to), 0.0) * inversesqrt(d2) * r * r / max(d2, r * r), 0.0, 0.92);
  }
  return hide;
}
`;

const CAST = {
  vertexShader: /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
void main() {
  #include <skinbase_vertex>
  vec3 transformed = position;
  #include <skinning_vertex>
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(transformed, 1.0);
}`,
  fragmentShader: "void main() { gl_FragColor = vec4(1.0); }",
};

/** The shared numbers for the ground's materials; a pet fills them in (createLit). */
export const BLOBS = 8;
export function groundShade() {
  return {
    uShadeMap: { value: null },
    uShadeTo: { value: [new Matrix4(), new Matrix4(), new Matrix4()] },
    uShadeOn: { value: new Vector3() },
    uShadeNear: { value: new Vector4(0, 0, 0, 0) },
    uBlob: { value: Array.from({ length: BLOBS }, () => new Vector4(0, -100, 0, 0.01)) },
    uGlowAt: { value: new Vector3() },
    uGlowTint: { value: new Vector3() },
  };
}

/** The light of one pet. `slots` are the street's shared numbers, `size` how fine the shadow pictures are. */
export function createLit({ slots, size = 768 }) {
  const map = new WebGLRenderTarget(size * 3, size, { minFilter: LinearFilter, magFilter: LinearFilter, depthTexture: new DepthTexture(size * 3, size, UnsignedIntType) });
  map.depthTexture.minFilter = map.depthTexture.magFilter = NearestFilter;
  const uniforms = {
    uSide: { value: Array.from({ length: 6 }, () => new Vector3()) },
    uKeyWay: { value: Array.from({ length: 3 }, () => new Vector3(0, 1, 0)) },
    uKeyTint: { value: Array.from({ length: 3 }, () => new Vector3()) },
    uShadeMap: slots.uShadeMap, uShadeTo: slots.uShadeTo, uShadeOn: slots.uShadeOn, uGlowAt: slots.uGlowAt, uGlowTint: slots.uGlowTint,
  };
  slots.uShadeMap.value = map.depthTexture;
  const material = new ShaderMaterial({ ...CAST, side: 2 }), casters = [];
  const cams = [0, 1, 2].map(() => {
    const cam = new OrthographicCamera(-HALF, HALF, HALF, -HALF, 0, DEPTH * 2);
    cam.layers.set(LAYER);
    return cam;
  });
  const middle = new Vector3(), breath = new Vector4(0, -100, 0, 0);
  return {
    uniforms,
    breath,
    /** A copy of a mesh that only the shadow pictures see. */
    caster(mesh) {
      const copy = new SkinnedMesh(mesh.geometry, material);
      copy.bind(mesh.skeleton, mesh.bindMatrix);
      copy.layers.set(LAYER);
      copy.frustumCulled = false;
      casters.push(copy);
      return copy;
    },
    /** @param root the pet · at the middle of its body in the scene · tall how far it reaches from there */
    update(renderer, street, root, at) {
      middle.copy(at);
      street.lightAt(middle, uniforms.uSide.value, uniforms.uKeyWay.value, uniforms.uKeyTint.value);
      const target = renderer.getRenderTarget(), clear = renderer.autoClear;
      renderer.setRenderTarget(map);
      renderer.clear();
      renderer.autoClear = false;
      uniforms.uKeyTint.value.forEach((tint, i) => {
        const on = tint.x + tint.y + tint.z > 0.004;
        slots.uShadeOn.value.setComponent(i, on ? 1 : 0);
        if (!on) return;
        const cam = cams[i];
        cam.position.copy(middle).addScaledVector(uniforms.uKeyWay.value[i], DEPTH);
        cam.up.set(0, 0, 1);
        cam.lookAt(middle);
        cam.updateMatrixWorld(true);
        slots.uShadeTo.value[i].multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
        map.viewport.set(size * i, 0, size, size);
        renderer.setRenderTarget(map);
        renderer.render(root, cam);
      });
      map.viewport.set(0, 0, size * 3, size);
      renderer.autoClear = clear;
      renderer.setRenderTarget(target);
      slots.uShadeNear.value.set(middle.x, middle.y, middle.z, 2.4);
    },
    dispose() {
      slots.uShadeNear.value.w = 0;
      slots.uShadeOn.value.set(0, 0, 0);
      slots.uShadeMap.value = null;
      map.depthTexture.dispose();
      map.dispose();
      material.dispose();
    },
  };
}
