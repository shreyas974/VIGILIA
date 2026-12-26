/**
 * The last step of a picture. On strong graphics cards the scene is first drawn as plain light, then very
 * bright places bleed a little into their surroundings, as in a real lens, and a film curve turns it into
 * colours for the screen. On others the materials do the film curve themselves and this step is skipped.
 */
import { HalfFloatType, LinearFilter, Mesh, NoBlending, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, WebGLRenderTarget } from "/vendor/three/three.js";
import { FILM_GLSL } from "./light.js";

const FLAT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** Draws one full-window picture with a small program. */
export function createPass(fragmentShader, uniforms, options = {}) {
  const material = new ShaderMaterial({ vertexShader: FLAT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, blending: NoBlending, ...options });
  const mesh = new Mesh(new PlaneGeometry(2, 2), material), scene = new Scene(), camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  mesh.frustumCulled = false;
  scene.add(mesh);
  return {
    uniforms,
    draw(renderer, target) {
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
    },
    dispose() {
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}

const DOWN = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uFrom;
uniform vec2 uStep;
uniform float uFirst;
vec3 at(vec2 o) { vec3 c = texture2D(uFrom, vUv + o * uStep).rgb; return uFirst > 0.5 ? min(c, vec3(60.0)) : c; }
void main() {
  vec3 c = at(vec2(0.0)) * 0.25;
  c += (at(vec2(-1.0, -1.0)) + at(vec2(1.0, -1.0)) + at(vec2(-1.0, 1.0)) + at(vec2(1.0, 1.0))) * 0.125;
  c += (at(vec2(-2.0, 0.0)) + at(vec2(2.0, 0.0)) + at(vec2(0.0, -2.0)) + at(vec2(0.0, 2.0))) * 0.0625;
  gl_FragColor = vec4(c, 1.0);
}`;
const UP = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uFrom, uAdd;
uniform vec2 uStep;
uniform float uShare;
void main() {
  vec3 c = texture2D(uFrom, vUv).rgb * 0.25;
  for (int i = 0; i < 4; i++) {
    float t = float(i) * 1.5707963;
    c += texture2D(uFrom, vUv + vec2(cos(t), sin(t)) * uStep).rgb * 0.125;
    c += texture2D(uFrom, vUv + vec2(cos(t + 0.785398), sin(t + 0.785398)) * 1.41421 * uStep).rgb * 0.0625;
  }
  gl_FragColor = vec4(mix(texture2D(uAdd, vUv).rgb, c, uShare), 1.0);
}`;
const LAST = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uPicture, uBleed;
uniform float uExposure, uTime, uGrain;
uniform vec2 uSize;
${FILM_GLSL}
void main() {
  vec3 c = mix(texture2D(uPicture, vUv).rgb, texture2D(uBleed, vUv).rgb, 0.055);
  vec2 p = (vUv - 0.5) * vec2(min(1.0, uSize.x / uSize.y), 1.0);
  c *= 1.0 - 0.32 * smoothstep(0.25, 1.05, length(p) * 1.35);
  c = film(c);
  float g = grainAt(gl_FragCoord.xy + fract(uTime * 7.13) * vec2(211.0, 97.0)) + grainAt(gl_FragCoord.yx + fract(uTime * 5.7) * 131.0);
  gl_FragColor = vec4(c + g * (uGrain * (1.0 - 0.6 * dot(c, vec3(0.333)))), 1.0);
}`;

export function createFinish(renderer, light, { levels = 6, samples = 4 } = {}) {
  const picture = new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples, minFilter: LinearFilter, magFilter: LinearFilter });
  const small = Array.from({ length: levels }, () => new WebGLRenderTarget(4, 4, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }));
  const back = small.slice(0, -1).map(() => new WebGLRenderTarget(4, 4, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }));
  const down = createPass(DOWN, { uFrom: { value: null }, uStep: { value: new Vector2() }, uFirst: { value: 0 } });
  const up = createPass(UP, { uFrom: { value: null }, uAdd: { value: null }, uStep: { value: new Vector2() }, uShare: { value: 0.6 } });
  const last = createPass(LAST, { uPicture: { value: picture.texture }, uBleed: { value: back[0].texture }, uExposure: light.uniforms.uExposure, uTime: light.uniforms.uTime, uGrain: { value: 0.016 }, uSize: { value: new Vector2(1, 1) } });
  const size = new Vector2();
  let width = 0, height = 0;
  return {
    get target() {
      return picture;
    },
    render(scene, camera) {
      renderer.getDrawingBufferSize(size);
      if (size.x !== width || size.y !== height) {
        [width, height] = [size.x, size.y];
        picture.setSize(width, height);
        last.uniforms.uSize.value.set(width, height);
        small.forEach((t, i) => {
          const w = Math.max(2, width >> (i + 1)), h = Math.max(2, height >> (i + 1));
          t.setSize(w, h);
          back[i]?.setSize(w, h);
        });
      }
      renderer.setRenderTarget(picture);
      renderer.clear();
      renderer.render(scene, camera);
      let from = picture;
      small.forEach((to, i) => {
        down.uniforms.uFrom.value = from.texture;
        down.uniforms.uStep.value.set(1 / from.width, 1 / from.height);
        down.uniforms.uFirst.value = i ? 0 : 1;
        down.draw(renderer, to);
        from = to;
      });
      for (let i = small.length - 2; i >= 0; i -= 1) {
        up.uniforms.uFrom.value = from.texture;
        up.uniforms.uAdd.value = small[i].texture;
        up.uniforms.uStep.value.set(1 / from.width, 1 / from.height);
        up.draw(renderer, back[i]);
        from = back[i];
      }
      last.draw(renderer, null);
    },
    dispose() {
      for (const t of [picture, ...small, ...back]) t.dispose();
      for (const p of [down, up, last]) p.dispose();
    },
  };
}
