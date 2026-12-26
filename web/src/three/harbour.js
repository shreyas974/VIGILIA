/**
 * The harbour itself: the modelled coast, copies of the small parts (lamps, boats, buoys, palms, grass,
 * gulls), the lighthouse beam and all the lamp light. It knows nothing about pages; they set levels
 * (which lamps are lit, how many boats are in, how high the water is) and call update().
 */
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Box3, Color, DirectionalLight, DoubleSide, DynamicDrawUsage, Euler, FogExp2, Group, HemisphereLight, InstancedMesh, Matrix3, Matrix4, Mesh, MeshBasicMaterial, Quaternion, ShaderMaterial, Vector3,
} from "/vendor/three/three.js";
import { LAMPS, createAir, dress } from "./air.js";
import { createSea } from "./sea.js";
import { createClouds, createDome, createGlows, createRain } from "./sky.js";

const BOATS = ["#b9553a", "#2f5d4a", "#c9952a", "#2f6f8f", "#8c3b28", "#4f7a45", "#b98a44", "#5a6f8c"];
const BUOYS = ["#b9553a", "#2f5d4a", "#c9952a"];
const WARM = new Color("#ffc46f");

/** Geometry with metres in it. The files store 13-bit numbers and a matrix; the wind shader needs metres. */
function plain(node, root) {
  const from = node.geometry, to = new BufferGeometry();
  const matrix = new Matrix4().copy(root.matrixWorld).invert().multiply(node.matrixWorld), turn = new Matrix3().getNormalMatrix(matrix);
  const p = from.attributes.position, n = from.attributes.normal, v = new Vector3();
  const position = new Float32Array(p.count * 3), normal = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i += 1) {
    v.fromBufferAttribute(p, i).applyMatrix4(matrix).toArray(position, i * 3);
    v.fromBufferAttribute(n, i).applyMatrix3(turn).normalize().toArray(normal, i * 3);
  }
  to.setAttribute("position", new BufferAttribute(position, 3));
  to.setAttribute("normal", new BufferAttribute(normal, 3));
  if (from.attributes.color) to.setAttribute("color", from.attributes.color);
  to.setIndex(from.index);
  return to;
}

function beamGeometry(length = 85, near = 0.35, far = 7, sides = 28) {
  const position = [], along = [], index = [];
  for (let i = 0; i <= sides; i += 1) {
    const a = (i / sides) * Math.PI * 2;
    for (const [x, r] of [[0, near], [length, far]]) {
      position.push(x, Math.cos(a) * r, Math.sin(a) * r);
      along.push(x / length);
    }
    if (i < sides) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute("along", new BufferAttribute(new Float32Array(along), 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/**
 * @param scene where to build it
 * @param model the loaded harbour file
 * @param settings one entry of SETTINGS in quality.js
 */
export function createHarbour(scene, model, settings, renderer) {
  const air = createAir();
  const u = air.uniforms;
  const root = model.scene;
  root.updateMatrixWorld(true);
  const node = (name) => root.getObjectByName(name);
  const anchors = {};
  root.traverse((o) => {
    if (o.name.startsWith("At_")) anchors[o.name.slice(3)] = { at: new Vector3().setFromMatrixPosition(o.matrixWorld), matrix: o.matrixWorld.clone() };
  });

  // ---- light
  const key = new DirectionalLight(0xffffff, 1);
  key.position.set(20, 30, 20);
  if (settings.shadow) {
    key.castShadow = true;
    key.shadow.mapSize.set(settings.shadow, settings.shadow);
    Object.assign(key.shadow.camera, { left: -17, right: 19, top: 16, bottom: -14, near: 1, far: 90 });
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.035;
    key.shadow.radius = 2.5;
  }
  key.target.position.set(4, 1, -2);
  const hemi = new HemisphereLight(0xffffff, 0x888888, 1);
  scene.add(key, key.target, hemi);
  scene.fog = new FogExp2(0xffffff, 0.0042);

  // ---- the coast
  const dressed = new Map();
  const wear = (material, options = {}) => {
    const id = `${material.name}|${JSON.stringify(options)}`;
    if (!dressed.has(id)) {
      const copy = material.clone();
      copy.name = id;
      if (material.name === "Brass") Object.assign(copy, { metalness: 0.25, roughness: 0.4 }); // there is no room around it to reflect, so more paint than metal
      dressed.set(id, dress(copy, air, { lamps: settings.lamps, ...options }));
    }
    return dressed.get(id);
  };
  const coast = new Group();
  scene.add(coast);
  for (const name of ["Headland", "Harbour", "Timber", "Metal", "Islet", "HillsNear", "HillsFar", "Glass", "Windows", "Lens"]) {
    const part = node(name);
    if (!part) continue;
    coast.attach(part);
    part.traverse((o) => {
      if (!o.isMesh) return;
      const far = name.startsWith("Hills");
      if (o.material.name === "WindowGlow" || o.material.name === "LampGlow" || o.material.name === "Glass") o.material = o.material.clone();
      else o.material = wear(o.material);
      o.castShadow = Boolean(settings.shadow) && !far && !["Glass", "Lens", "Windows"].includes(name);
      o.receiveShadow = Boolean(settings.shadow) && !far;
      o.matrixAutoUpdate = false;
      o.updateMatrix();
    });
  }
  const windowPane = node("Windows")?.isMesh ? node("Windows").material : coast.getObjectByName("Windows")?.material;
  const lensGlow = new MeshBasicMaterial({ color: 0xffffff, fog: false });
  const lens = coast.getObjectByName("Lens");
  if (lens) lens.material = lensGlow;

  // ---- copies of the small parts
  const kitRoot = node("Kit") ?? root;
  const shapes = {};
  kitRoot.traverse((o) => {
    if (o.isMesh) shapes[o.parent?.name?.startsWith("Kit_") && o.parent !== kitRoot ? `${o.parent.name}:${o.material.name}` : o.name] = o;
  });
  const parts = (name) => Object.entries(shapes).filter(([id]) => id === name || id.startsWith(`${name}:`)).map(([, o]) => o);
  const places = (prefix) => Object.entries(anchors).filter(([id]) => id.startsWith(prefix)).map(([, a]) => a);
  /** One InstancedMesh for each material of a part, at the given places. */
  const copies = (name, spots, { material, glow = false, shadow = true, ...options } = {}) =>
    parts(name).map((shape) => {
      const mesh = new InstancedMesh(plain(shape, kitRoot), glow ? new MeshBasicMaterial({ color: 0xffffff, fog: false }) : (material ?? wear(shape.material, options)), spots.length);
      spots.forEach((s, i) => mesh.setMatrixAt(i, s.matrix));
      mesh.castShadow = Boolean(settings.shadow) && shadow && !glow;
      mesh.receiveShadow = Boolean(settings.shadow) && !glow;
      mesh.frustumCulled = false;
      scene.add(mesh);
      return mesh;
    });

  const lampSpots = places("Lamp_");
  copies("Kit_Lamp", lampSpots);
  copies("Kit_LampMetal", lampSpots);
  const lampGlass = copies("Kit_LampGlow", lampSpots, { glow: true })[0];
  const flame = new Vector3();
  new Box3().setFromBufferAttribute(lampGlass.geometry.attributes.position).getCenter(flame);
  const flames = lampSpots.map((s) => flame.clone().applyMatrix4(s.matrix));
  const houseLamp = anchors.HouseLamp?.at ?? new Vector3(4, 5, -4);

  const palmA = places("PalmA_"), palmB = places("PalmB_");
  copies("Kit_Palm", palmA, { sway: "palm" });
  copies("Kit_PalmB", palmB, { sway: "palm" });
  for (const mesh of [...copies("Kit_PalmLeaf", palmA, { sway: "palm" }), ...copies("Kit_PalmBLeaf", palmB, { sway: "palm" })]) mesh.material.side = DoubleSide;
  const tufts = places("Tuft_");
  const grass = copies("Kit_Tuft", tufts, { sway: "grass", shadow: false });
  for (const mesh of grass) {
    mesh.material.side = DoubleSide;
    mesh.count = Math.round(tufts.length * settings.tufts);
    mesh.visible = mesh.count > 0;
  }
  if (anchors.Flag) {
    copies("Kit_Flag", [anchors.Flag]);
    const wind = u.uWind.value;
    const turned = new Matrix4().makeRotationY(-Math.atan2(wind.y, wind.x)).premultiply(anchors.Flag.matrix);
    for (const mesh of copies("Kit_FlagCloth", [{ matrix: turned }], { sway: "cloth" })) mesh.material.side = DoubleSide;
  }

  const boatSpots = places("Boat_"), buoySpots = places("Buoy_");
  const boatBand = copies("Kit_BoatBand", boatSpots), buoyBand = copies("Kit_BuoyBand", buoySpots); // the painted parts, each its own colour
  const boatParts = [...boatBand, ...["Kit_Boat", "Kit_BoatWood", "Kit_BoatMetal"].flatMap((name) => copies(name, boatSpots))];
  const boatGlow = copies("Kit_BoatGlow", boatSpots, { glow: true });
  const buoyParts = [...buoyBand, ...["Kit_Buoy", "Kit_BuoyBelt", "Kit_BuoyMetal"].flatMap((name) => copies(name, buoySpots))];
  const buoyGlow = copies("Kit_BuoyGlow", buoySpots, { glow: true });
  for (const mesh of [...boatParts, ...boatGlow, ...buoyParts, ...buoyGlow]) mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  const centre = (mesh) => new Box3().setFromBufferAttribute(mesh.geometry.attributes.position).getCenter(new Vector3());
  const boatFlame = centre(boatGlow[0]), buoyFlame = centre(buoyGlow[0]);

  const gullSpots = Array.from({ length: 6 }, () => ({ matrix: new Matrix4() }));
  const gulls = copies("Kit_Gull", gullSpots, { sway: "gull", shadow: false });
  for (const mesh of gulls) {
    mesh.material.side = DoubleSide;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  }

  // ---- water, sky, light
  const sea = createSea(air, { lines: settings.sea, mirror: settings.mirror });
  scene.add(sea.mesh);
  const dome = createDome(air);
  scene.add(dome);
  const clouds = settings.clouds ? createClouds(air, ["Kit_CloudA", "Kit_CloudB"].map((name) => plain(parts(name)[0], kitRoot))) : null;
  if (clouds) scene.add(...clouds.meshes);
  const rain = createRain(air, settings.rain);
  scene.add(rain);
  const EXTRA = 2;
  const GLOWS = 5 + 1 + 1 + boatSpots.length + buoySpots.length + 2 + EXTRA;
  const glows = createGlows(air, GLOWS);
  scene.add(glows.mesh);
  const beam = new Mesh(beamGeometry(), new ShaderMaterial({
    uniforms: { uPower: { value: 0 }, uTint: { value: new Color("#ffe3ae") } },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    toneMapped: false,
    vertexShader: /* glsl */ `
attribute float along;
varying float vAlong;
varying vec3 vN, vAt;
void main() {
  vec4 at = modelMatrix * vec4(position, 1.0);
  vAlong = along;
  vAt = at.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * at;
}`,
    fragmentShader: /* glsl */ `
varying float vAlong;
varying vec3 vN, vAt;
uniform float uPower;
uniform vec3 uTint;
void main() {
  float soft = pow(abs(dot(normalize(vN), normalize(cameraPosition - vAt))), 1.7);
  float near = smoothstep(2.0, 22.0, distance(cameraPosition, vAt)); // never blinding when it sweeps past
  gl_FragColor = vec4(uTint * soft * near * exp(-vAlong * 3.4) * smoothstep(0.0, 0.015, vAlong) * uPower, 1.0);
  #include <colorspace_fragment>
}`,
  }));
  const beamBack = new Mesh(beam.geometry, beam.material);
  beamBack.rotation.y = Math.PI;
  const lantern = new Group();
  lantern.position.copy(anchors.Lens?.at ?? new Vector3(10.8, 14, -6.6));
  lantern.add(beam, beamBack);
  beam.renderOrder = beamBack.renderOrder = 12;
  scene.add(lantern);

  const box = new Box3().setFromObject(coast.getObjectByName("Headland")).union(new Box3().setFromObject(coast.getObjectByName("Islet") ?? coast.getObjectByName("Headland")));
  box.min.addScalar(-1);
  box.max.addScalar(1);
  sea.sound(renderer, scene, [coast.getObjectByName("Headland"), coast.getObjectByName("Islet")], box);

  // ---- what pages can set; everything moves to its level softly
  const level = { lamps: new Float32Array(5).fill(1), window: 1, house: 1, beam: 1, tide: 0, lantern: 1, boats: new Float32Array(boatSpots.length).fill(1), boatLamps: new Float32Array(boatSpots.length).fill(1) };
  const now = { lamps: new Float32Array(5).fill(1), window: 1, house: 1, beam: 1, tide: 0, boats: new Float32Array(boatSpots.length).fill(1), boatLamps: new Float32Array(boatSpots.length).fill(1) };
  const hand = new Vector3(0, -100, 0); // where the keeper's lantern is
  const boatBase = boatSpots.map((s) => ({ at: new Vector3().setFromMatrixPosition(s.matrix), yaw: new Euler().setFromRotationMatrix(s.matrix, "YXZ").y, push: 0 }));
  const buoyBase = buoySpots.map((s) => ({ at: new Vector3().setFromMatrixPosition(s.matrix), yaw: new Euler().setFromRotationMatrix(s.matrix, "YXZ").y, push: 0 }));

  const tint = new Color();
  function paint(meshes, colours) {
    for (const mesh of meshes) {
      colours.forEach((c, i) => i < mesh.count && mesh.setColorAt(i, tint.set(c)));
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
  paint(boatBand, BOATS);
  paint(buoyBand, BUOYS);

  let shownTide = null;
  function setAir(next) {
    level.tide = next.tide ?? level.tide;
    air.set({ ...next, tide: now.tide });
    sea.steer();
    key.color.copy(u.uKeyColour.value);
    const strength = Math.max(key.color.r, key.color.g, key.color.b, 1e-4);
    key.color.multiplyScalar(1 / strength);
    key.intensity = strength;
    key.position.copy(u.uKey.value).multiplyScalar(45).add(key.target.position);
    hemi.color.copy(air.hemi.sky);
    hemi.groundColor.copy(air.hemi.ground);
    hemi.intensity = air.hemi.power * 2.35;
    scene.fog.color.copy(u.uHorizon.value).lerp(u.uMiddle.value, 0.25);
    const visibility = Math.max(0.6, Math.min(24, next.weather?.visibility ?? 24)); // km
    scene.fog.density = 0.0034 + 0.012 / (visibility + 0.6) + u.uRain.value * 0.0035;
    sea.uniforms.uFog.value = scene.fog.density * 1.15;
    rain.visible = u.uRain.value > 0.004;
    if (settings.shadow) key.shadow.needsUpdate = true;
  }

  const m = new Matrix4(), at = new Vector3(), q = new Quaternion(), e = new Euler(0, 0, 0, "YXZ"), one = new Vector3(1, 1, 1), size = new Vector3(), wave = {};
  function float(meshes, base, i, share, sizeNow, time, length, out) {
    const b = base[i];
    b.push *= share;
    sea.surface(b.at.x, b.at.z, wave);
    const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
    // slope along and across the hull, softened by its length
    const pitch = Math.atan((wave.sx * s + wave.sz * c) * length), roll = Math.atan((wave.sx * c - wave.sz * s) * length * 1.5);
    e.set(-pitch + Math.sin(time * 1.1 + i) * 0.012, b.yaw + Math.sin(time * 0.23 + i * 1.7) * 0.05, roll + b.push * Math.sin(time * 5));
    at.set(b.at.x + Math.sin(time * 0.31 + i) * 0.05, wave.y - b.push * 0.12, b.at.z);
    m.compose(at, q.setFromEuler(e), size.copy(one).multiplyScalar(Math.max(sizeNow, 0.0001)));
    for (const mesh of meshes) mesh.setMatrixAt(i, m);
    return out.applyMatrix4(m);
  }

  const point = new Vector3();
  const api = {
    scene,
    air,
    sea,
    anchors,
    level,
    flames,
    boats: boatBase,
    beamTurn: 0,
    setAir,
    paintBoats: (colours) => paint(boatBand, colours),
    /** Where the keeper's lantern hangs and how bright it is. */
    carry(position, strength) {
      hand.copy(position);
      level.lantern = strength;
    },
    /** The brand's floating V (mark.js), when a page shows one. */
    mark: null,
    /** Two more lamps a page may light: { at, colour, size, power } or null. */
    extra: [null, null],
    buoys: buoyBase,
    /** A touch: the boat or buoy rocks and the water rings. */
    nudge(kind, i, strength = 0.09) {
      const b = (kind === "boat" ? boatBase : buoyBase)[i];
      if (!b) return;
      if (b.push < strength * 0.4) sea.touch(b.at.x, b.at.z, 0.22);
      b.push = Math.max(b.push, strength);
    },
    /** @param dt seconds since the last frame (0 while the picture is paused) */
    update(dt, camera) {
      u.uTime.value += dt;
      sea.settle(dt);
      const time = u.uTime.value, soft = dt ? 1 - Math.exp(-dt * 3.2) : 1, share = Math.exp(-dt * 1.1);
      const ease = (name) => (now[name] += (level[name] - now[name]) * soft);
      ease("window");
      ease("house");
      ease("beam");
      now.tide += (level.tide - now.tide) * (dt ? 1 - Math.exp(-dt * 0.9) : 1);
      u.uTide.value = Math.max(-1.1, Math.min(1.1, now.tide));
      const night = u.uNight.value, dark = 0.1 + 0.9 * night;
      // jetty lamps
      for (let i = 0; i < 5; i += 1) {
        now.lamps[i] += (level.lamps[i] - now.lamps[i]) * soft;
        const l = now.lamps[i] * (0.97 + 0.03 * Math.sin(time * 2.1 + i * 2)), f = flames[i];
        u.uLamps.value[i].set(f.x, f.y, f.z, l * dark * 1.5);
        lampGlass.setColorAt(i, tint.copy(WARM).multiplyScalar(0.35 + l * (0.65 + night)));
        glows.set(i, f.x, f.y, f.z, 0.95, 1, 0.72, 0.38, l * (0.08 + 0.56 * night));
      }
      lampGlass.instanceColor.needsUpdate = true;
      u.uLamps.value[5].set(houseLamp.x, houseLamp.y, houseLamp.z + 0.3, now.house * dark * 1.7);
      glows.set(5, houseLamp.x, houseLamp.y, houseLamp.z, 1.0, 1, 0.72, 0.38, now.house * (0.05 + 0.5 * night));
      u.uLamps.value[6].set(hand.x, hand.y, hand.z, level.lantern * (0.25 + 0.75 * night) * 0.95);
      glows.set(6, hand.x, hand.y, hand.z, 0.75, 1, 0.74, 0.42, hand.y > -50 ? level.lantern * (0.16 + 0.6 * night) : 0);
      let g = 7;
      for (let i = 0; i < boatBase.length; i += 1, g += 1) {
        now.boats[i] += (level.boats[i] - now.boats[i]) * soft;
        now.boatLamps[i] += (level.boatLamps[i] - now.boatLamps[i]) * soft;
        float([...boatParts, ...boatGlow], boatBase, i, share, now.boats[i], time, 0.55, point.copy(boatFlame));
        const l = now.boatLamps[i] * now.boats[i];
        for (const mesh of boatGlow) mesh.setColorAt(i, tint.copy(WARM).multiplyScalar(0.3 + l * (0.6 + night)));
        glows.set(g, point.x, point.y, point.z, 0.62, 1, 0.72, 0.38, l * (0.05 + 0.6 * night));
      }
      for (let i = 0; i < buoyBase.length; i += 1, g += 1) {
        float([...buoyParts, ...buoyGlow], buoyBase, i, share, 1, time, 1.3, point.copy(buoyFlame));
        const pulse = Math.max(0, Math.sin(time * 1.5 + i * 2.1)) ** 4; // a slow sea mark, about once in four seconds
        for (const mesh of buoyGlow) mesh.setColorAt(i, tint.copy(WARM).multiplyScalar(0.25 + pulse * (0.7 + night)));
        glows.set(g, point.x, point.y, point.z, 0.85, 1, 0.72, 0.38, pulse * (0.08 + 0.6 * night));
      }
      for (const mesh of [...boatParts, ...boatGlow, ...buoyParts, ...buoyGlow]) mesh.instanceMatrix.needsUpdate = true;
      for (const mesh of [...boatGlow, ...buoyGlow]) mesh.instanceColor.needsUpdate = true;
      // lighthouse: one turn in sixteen seconds
      api.beamTurn += (dt * Math.PI * 2) / 16;
      lantern.rotation.y = api.beamTurn;
      const to = at.copy(camera.position).sub(lantern.position).setY(0).normalize();
      const facing = Math.abs(Math.cos(api.beamTurn) * to.x - Math.sin(api.beamTurn) * to.z) ** 40;
      beam.material.uniforms.uPower.value = now.beam * night ** 1.7 * 0.34;
      lantern.visible = beam.material.uniforms.uPower.value > 0.004;
      lensGlow.color.copy(WARM).multiplyScalar(0.55 + now.beam * (0.4 + 1.4 * night));
      glows.set(g, lantern.position.x, lantern.position.y, lantern.position.z, 2.6 + facing * 2.4, 1, 0.82, 0.55, now.beam * (0.05 + night * (0.55 + facing * 0.6)));
      if (api.mark) {
        api.mark.update(dt, sea, night);
        api.mark.lamp(point);
        glows.set(g + 1, point.x, point.y, point.z, 0.8, 1, 0.74, 0.42, 0.1 + 0.6 * night);
      } else glows.set(g + 1, 0, -100, 0, 0.1, 0, 0, 0, 0);
      for (let i = 0; i < EXTRA; i += 1) {
        const e = api.extra[i];
        if (e) glows.set(g + 2 + i, e.at.x, e.at.y, e.at.z, e.size, e.colour.r, e.colour.g, e.colour.b, e.power * (0.16 + 0.6 * night));
        else glows.set(g + 2 + i, 0, -100, 0, 0.1, 0, 0, 0, 0);
      }
      glows.commit();
      if (windowPane) windowPane.emissiveIntensity = 0.12 + now.window * (0.15 + 1.35 * night);
      // gulls in daylight
      for (const mesh of gulls) {
        mesh.visible = night < 0.7 && u.uRain.value < 0.3;
        if (!mesh.visible) continue;
        for (let i = 0; i < mesh.count; i += 1) {
          const a = time * (0.16 + i * 0.013) + i * 1.3, r = 9 + i * 2.1;
          at.set(6 + Math.cos(a) * r, 13.5 + i * 0.9 + Math.sin(time * 0.4 + i) * 0.8, -9 + Math.sin(a) * r * 0.8);
          e.set(0.05, -a, 0.28);
          m.compose(at, q.setFromEuler(e), size.set(1.25, 1.25, 1.25));
          mesh.setMatrixAt(i, m);
        }
        mesh.instanceMatrix.needsUpdate = true;
      }
      clouds?.update();
      sea.follow(camera);
      shownTide = now.tide;
    },
    /** The picture in the water, before the picture itself. */
    reflect(target, camera) {
      sea.reflect(target, scene, camera, [dome, ...(clouds?.meshes ?? []), rain, glows.mesh, lantern]);
    },
    get tide() {
      return shownTide ?? 0;
    },
    dispose() {
      scene.traverse((o) => {
        o.geometry?.dispose();
        for (const material of [o.material].flat()) material?.dispose?.();
      });
      sea.dispose();
      air.dispose();
      key.shadow?.map?.dispose();
    },
  };
  return api;
}
