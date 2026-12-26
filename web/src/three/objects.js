/**
 * The instruments of the command centre, modelled in Blender (assets/blender/dashboard). Signpost,
 * logbook, compass and lantern stand for pages of the app. The vane, the weather sign and the signal mast
 * follow the readings the page shows in words; without a reading they rest.
 */
import { Color, Group, Mesh, MeshBasicMaterial, Vector3 } from "/vendor/three/three.js";
import { direction, dress } from "./air.js";
import { loadModel } from "./loader.js";

export const OBJECTS = Object.freeze(["signpost", "logbook", "compass", "lantern", "vane", "signal", "weather"]);
/** One colour and one shape for each answer to "is now a good time to walk": circle, triangle, octagon. */
const SIGNALS = Object.freeze({ fine: ["Signal_Fine", "#4fd487"], care: ["Signal_Care", "#ffb02e"], wait: ["Signal_Wait", "#ff4d3a"] });
const GLOW = { Sun: "#ffcf6e", Moon: "#f7ebcb", Bolt: "#ffe06a" };
const NORTH = direction({ altitude: 0, azimuth: 0 });

/** The parts of each weather sign: which model, where, and how large. */
const SIGNS = Object.freeze({
  Sun: [["Sun", 0, 0, 0, 1]],
  Moon: [["Moon", 0, 0, 0, 1]],
  SunCloud: [["Sun", -0.24, 0.2, -0.2, 0.82], ["Cloud", 0.2, -0.12, 0.12, 0.86]],
  MoonCloud: [["Moon", -0.26, 0.2, -0.2, 0.82], ["Cloud", 0.2, -0.12, 0.12, 0.86]],
  Cloud: [["Cloud", 0.26, 0.16, -0.22, 0.74], ["Cloud", -0.06, -0.06, 0.12, 1.05]],
  Mist: [["Mist", 0, 0.3, 0, 0.9], ["Mist", 0.16, 0, 0.08, 1.05], ["Mist", -0.1, -0.3, 0, 0.95]],
  Drop: [["Cloud", 0, 0.16, 0, 1.1], ["Drop", -0.28, -0.4, 0.05, 1], ["Drop", 0.02, -0.4, 0.05, 1], ["Drop", 0.3, -0.4, 0.05, 1]],
  Bolt: [["Cloud", 0, 0.2, 0, 1.1], ["Bolt", 0.02, -0.38, 0.1, 1], ["Drop", -0.34, -0.4, 0.05, 0.85], ["Drop", 0.36, -0.4, 0.05, 0.85]],
});

/** `sign` as weatherSign() gives it, with a cloud beside the sun or moon when the sky is partly cloudy. */
export const signFor = (sign, code) => (code === 2 && (sign === "Sun" || sign === "Moon") ? `${sign}Cloud` : sign);

export async function createObjects({ air, lamps = 7, shadow = false }) {
  const model = (await loadModel("dashboard")).scene;
  model.updateMatrixWorld(true);
  const nodes = {}, own = [], lit = [], spring = {};
  for (const name of OBJECTS) {
    const node = model.getObjectByName(`Obj_${name[0].toUpperCase()}${name.slice(1)}`);
    const root = new Group();
    node.position.set(0, 0, 0);
    root.add(node);
    root.updateMatrixWorld(true);
    nodes[name] = root;
    spring[name] = { at: 0, speed: 0 };
  }
  const keep = (material) => {
    own.push(material);
    return material;
  };
  const wear = new Map();
  for (const root of Object.values(nodes)) {
    root.traverse((o) => {
      if (!o.isMesh) return;
      const { name } = o.material;
      if (name === "LampGlow") {
        o.material = keep(new MeshBasicMaterial({ color: "#ffc46f", fog: false }));
        return;
      }
      if (!wear.has(name)) {
        const material = keep(o.material.clone());
        material.name = name;
        if (name === "Brass") Object.assign(material, { metalness: 0.25, roughness: 0.38 });
        if (name === "Glass") material.depthWrite = false;
        wear.set(name, name === "Glass" ? material : dress(material, air, { lamps }));
        if (name !== "Glass") lit.push(material);
      }
      o.material = wear.get(name);
      o.castShadow = shadow && name !== "Glass";
      o.receiveShadow = shadow;
    });
  }

  /** Lets a part turn round the upright axis of its object, whatever matrix the file gave it. */
  function pivot(root, name) {
    const part = root.getObjectByName(name), group = new Group();
    root.add(group);
    group.updateMatrixWorld(true);
    group.attach(part);
    return group;
  }
  const arrow = pivot(nodes.vane, "Vane_Arrow"), cups = pivot(nodes.vane, "Vane_Cups"), needle = pivot(nodes.compass, "Compass_Needle");
  const lampsOn = Object.fromEntries(Object.entries(SIGNALS).map(([id, [mesh, colour]]) => [id, { mesh: nodes.signal.getObjectByName(mesh), colour: new Color(colour), now: 0 }]));

  // the weather sign: put together from the parts, each in the middle of its own group
  const shapes = {};
  nodes.weather.traverse((o) => {
    if (o.isMesh && o.name.startsWith("Wx_")) shapes[o.name.slice(3)] = o;
  });
  const signs = {};
  const cloudy = keep(dress(shapes.Cloud.material.clone(), air, { lamps })), wet = keep(dress(shapes.Drop.material.clone(), air, { lamps }));
  for (const [id, parts] of Object.entries(SIGNS)) {
    const group = (signs[id] = new Group());
    group.visible = false;
    for (const [name, x, y, z, size] of parts) {
      const shape = shapes[name], holder = new Group(), part = new Mesh(shape.geometry, GLOW[name] ? shape.material : name === "Drop" ? wet : cloudy);
      part.scale.copy(shape.scale);
      part.quaternion.copy(shape.quaternion);
      shape.geometry.computeBoundingBox();
      part.position.copy(shape.geometry.boundingBox.getCenter(new Vector3())).multiply(shape.scale).applyQuaternion(shape.quaternion).negate();
      if (GLOW[name]) shape.material.color.set(GLOW[name]);
      holder.add(part);
      holder.position.set(x, y, z);
      holder.scale.setScalar(size);
      Object.assign(holder.userData, { name, y, x });
      group.add(holder);
    }
    nodes.weather.add(group);
  }
  for (const shape of Object.values(shapes)) shape.removeFromParent();

  let clock = 0, sign = null, grown = 0, speed = 0, spin = 0, toward = arrow.rotation.y, signal = null;
  const turnTo = (from, to, share) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * share;
  const at = new Vector3();
  return {
    nodes,
    /** Speed in m/s and where the wind comes from in degrees, or null for no reading. */
    wind(metres, from) {
      speed = metres ?? 0;
      if (from !== null && from !== undefined) {
        direction({ altitude: 0, azimuth: from }, at);
        toward = Math.atan2(at.x, at.z); // the arrow points to where the wind comes from
      }
    },
    /** A key of SIGNS (see signFor), or null: no reading, no sign. */
    sky(next) {
      if (next === sign) return;
      sign = next in signs ? next : null;
      grown = 0;
      for (const [id, group] of Object.entries(signs)) group.visible = id === sign;
    },
    /** "fine", "care", "wait" or null: all three lamps dark. */
    walk(next) {
      signal = next;
    },
    /** Where the lamp that is on hangs, for its glow; null while none is on. */
    lit(out) {
      const lamp = lampsOn[signal];
      if (!lamp) return null;
      lamp.mesh.geometry.boundingBox ?? lamp.mesh.geometry.computeBoundingBox();
      return { at: lamp.mesh.localToWorld(lamp.mesh.geometry.boundingBox.getCenter(out)), colour: lamp.colour, power: lamp.now };
    },
    /** A touch: the object answers with a small hop. */
    hop(name, strength = 1) {
      if (spring[name]) spring[name].speed += 2.4 * strength;
      if (name === "compass") spin += 5 * strength;
    },
    update(dt, night) {
      clock += dt;
      const soft = (rate) => (dt ? 1 - Math.exp(-dt * rate) : 1);
      const gust = Math.min(1, speed / 6);
      arrow.rotation.y = turnTo(arrow.rotation.y, toward + (0.06 + 0.12 * gust) * Math.sin(clock * 0.9) * Math.min(1, speed), soft(1.6));
      cups.rotation.y += dt * speed * 1.1;
      spin *= Math.exp(-dt * 0.9);
      needle.rotation.y = turnTo(needle.rotation.y, Math.atan2(-NORTH.x, -NORTH.z) + 0.05 * Math.sin(clock * 1.3), soft(2.2)) + spin * dt * 4;
      grown += (1 - grown) * soft(5);
      if (sign) {
        const group = signs[sign];
        group.scale.setScalar(0.4 + 0.6 * grown);
        group.position.y = 0.07 * Math.sin(clock * 1.1);
        group.rotation.y = 0.28 * Math.sin(clock * 0.45);
        for (const part of group.children) {
          const { name, x, y } = part.userData;
          if (name === "Sun") part.rotation.z = clock * 0.12;
          if (name === "Mist") part.position.x = x + 0.14 * Math.sin(clock * 0.6 + y * 4);
          if (name === "Bolt") part.scale.setScalar(0.96 + 0.1 * Math.max(0, Math.sin(clock * 7)) * Math.max(0, Math.sin(clock * 0.9)));
          if (name === "Drop") {
            const fall = dt ? (clock * 0.9 + x * 2.3 + 10) % 1 : 0.35;
            part.position.y = y + 0.16 - fall * 0.62;
            part.scale.setScalar(Math.sin(Math.PI * Math.min(1, fall * 1.15 + 0.08)) ** 0.6);
          }
        }
      }
      for (const id of Object.keys(lampsOn)) {
        const lamp = lampsOn[id], on = id === signal ? (id === "wait" ? 0.72 + 0.28 * Math.sin(clock * 3.2) : 1) : 0;
        lamp.now += (on - lamp.now) * soft(6);
        lamp.mesh.material.color.copy(lamp.colour).multiplyScalar(0.13 + lamp.now * (0.95 + 0.5 * night));
      }
      cloudy.emissive.setRGB(0.42, 0.45, 0.52).multiplyScalar(0.55 * night); // a sign stays readable in the dark
      wet.emissive.setRGB(0.1, 0.32, 0.46).multiplyScalar(night);
      for (const material of lit) material.emissive.setRGB(0.05, 0.045, 0.04).multiplyScalar(night);
      for (const [name, s] of Object.entries(spring)) {
        s.speed += (-s.at * 160 - s.speed * 9) * Math.min(dt, 0.03);
        s.at += s.speed * Math.min(dt, 0.03);
        nodes[name].scale.set(1 - s.at * 0.35, 1 + s.at, 1 - s.at * 0.35);
      }
    },
    dispose() {
      for (const material of own) material.dispose();
    },
  };
}
