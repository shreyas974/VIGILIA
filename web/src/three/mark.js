/**
 * VIGILIA's V as an object in the harbour: it floats on its life ring, its lamp is lit, and it turns
 * round when someone touches it.
 */
import { Group, MeshBasicMaterial, Vector3 } from "/vendor/three/three.js";
import { dress } from "./air.js";
import { loadModel } from "./loader.js";

export async function createMark({ air, size = 1 }) {
  const model = await loadModel("mark");
  const root = new Group(), figure = model.scene, wave = {}, lamp = new Vector3(0, 0.47, 0);
  const lit = [];
  let glow = null, spin = 0, speed = 0, push = 0, clock = 0, turned = 0.35;
  figure.traverse((o) => {
    if (!o.isMesh) return;
    const { name } = o.material;
    if (name === "LampGlow") {
      glow = o.material = new MeshBasicMaterial({ color: 0xffc46f, fog: false });
      return;
    }
    const material = o.material.clone();
    if (name === "Brass") Object.assign(material, { metalness: 0.25, roughness: 0.38 });
    o.material = dress(material, air, {});
    lit.push(o.material);
    o.castShadow = true;
  });
  figure.position.y = 0.72; // the ring lies in the water, the letter stands above it
  root.add(figure);
  root.scale.setScalar(size);

  return {
    root,
    /** Turns once, the way a coin does. */
    turn() {
      speed = 9;
      push = 0.12;
    },
    /** Which way it faces when nobody touches it, in radians. */
    face(angle) {
      turned = angle;
    },
    lamp: (out) => root.localToWorld(out.copy(lamp).setY(lamp.y + 0.72)),
    update(dt, sea, night) {
      clock += dt;
      speed *= Math.exp(-dt * 1.5);
      push *= Math.exp(-dt * 1.2);
      spin += speed * dt;
      if (speed < 1.2) spin += (Math.round(spin / (Math.PI * 2)) * Math.PI * 2 - spin) * (1 - Math.exp(-dt * 2.2)); // comes to rest facing forward
      sea.surface(root.position.x, root.position.z, wave);
      root.position.y = wave.y - push * 0.4;
      root.rotation.set(wave.sz * 0.8 + push * Math.sin(clock * 5), turned + spin + Math.sin(clock * 0.4) * 0.12, -wave.sx * 0.8 + push * Math.cos(clock * 4.3));
      glow?.color.setRGB(1, 0.77, 0.44).multiplyScalar(0.8 + night * 0.9);
      for (const material of lit) material.emissive.setRGB(0.09, 0.062, 0.028).multiplyScalar(night); // its own lamp shines on it
    },
    dispose() {
      figure.traverse((o) => o.isMesh && o.material.dispose());
    },
  };
}
