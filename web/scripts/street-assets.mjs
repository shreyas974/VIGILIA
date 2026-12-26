// Makes the files the website loads for the street, from what scripts/street/pack.py wrote:
//
//   node scripts/street-assets.mjs
//
// assets/exports/street/{mesh.json,mesh.bin}   → web/3d/street.<hash>.glb.gz (GLB, meshopt, gzip)
// assets/exports/street/way.bin                → web/3d/way.<hash>.bin.gz
// assets/exports/street/web/*.webp             → web/3d/<name>.<hash>.webp
// assets/exports/street/diya.glb               → web/3d/diya.<hash>.glb.gz (from scripts/street/diya.py)
// and the list of them all in src/three/street-assets.js. The old files of the same names go.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { Accessor, Document, NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRMeshQuantization } from "@gltf-transform/extensions";
import { meshopt, prune, reorder, weld } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(web, "..", "assets", "exports", "street");
const to = join(web, "3d");
const manifest = join(web, "src", "three", "street-assets.js");
if (!existsSync(join(from, "mesh.json"))) throw new Error(`${from} is empty. Run scripts/street/bake.py and pack.py first.`);

function write(name, ending, bytes) {
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 8), file = `${name}.${hash}.${ending}`;
  for (const old of readdirSync(to)) if (old !== file && new RegExp(`^${name}\\.[0-9a-f]{8}\\.${ending.replaceAll(".", "\\.")}$`).test(old)) rmSync(join(to, old));
  writeFileSync(join(to, file), bytes);
  return { url: `/3d/${file}`, bytes: bytes.length };
}

// ---- the mesh
const plan = JSON.parse(readFileSync(join(from, "mesh.json"), "utf8"));
const raw = readFileSync(join(from, "mesh.bin"));
const memory = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
const ARRAYS = { int16: Int16Array, uint16: Uint16Array, int8: Int8Array, uint8: Uint8Array, uint32: Uint32Array };
const doc = new Document();
doc.getRoot().getAsset().generator = "VIGILIA scripts/street";
const buffer = doc.createBuffer(), scene = doc.createScene("street");
doc.createExtension(KHRMeshQuantization).setRequired(true);
const materials = new Map();
let triangles = 0;
for (const [group, { low, high }] of Object.entries(plan.grids)) {
  const half = high.map((v, i) => (v - low[i]) / 2), middle = high.map((v, i) => (v + low[i]) / 2);
  const node = doc.createNode(group).setTranslation([middle[0], middle[2], -middle[1]]).setScale([half[0], half[2], half[1]]);
  scene.addChild(node);
  for (const piece of plan.primitives.filter((p) => p.group === group)) {
    if (!materials.has(piece.name)) materials.set(piece.name, doc.createMaterial(piece.name));
    const primitive = doc.createPrimitive().setMaterial(materials.get(piece.name));
    for (const [semantic, { type, size, at }] of Object.entries(piece.attributes)) {
      let array = new ARRAYS[type](memory, at[0], at[1]), width = size;
      if (semantic === "NORMAL") {
        array = array.filter((_, i) => i % 4 < 3); // the fourth number only filled the space
        width = 3;
      }
      const kind = { 2: Accessor.Type.VEC2, 3: Accessor.Type.VEC3, 4: Accessor.Type.VEC4 }[width];
      primitive.setAttribute(semantic, doc.createAccessor().setType(kind).setArray(array.slice()).setNormalized(true).setBuffer(buffer));
    }
    const index = new Uint32Array(memory, piece.index[0], piece.index[1]);
    triangles += index.length / 3;
    primitive.setIndices(doc.createAccessor().setType(Accessor.Type.SCALAR).setArray(piece.vertices < 65535 ? Uint16Array.from(index) : index.slice()).setBuffer(buffer));
    const name = `${piece.kind}-${piece.name}-${group}`;
    node.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(primitive)).setExtras({ kind: piece.kind, surface: piece.name, repeat: piece.repeat }));
  }
}
await MeshoptEncoder.ready;
await doc.transform(reorder({ encoder: MeshoptEncoder, target: "size" }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ "meshopt.encoder": MeshoptEncoder });
const glb = await io.writeBinary(doc);
const street = write("street", "glb.gz", gzipSync(glb, { level: 9 }));
const way = write("way", "bin.gz", gzipSync(readFileSync(join(from, "way.bin")), { level: 9 }));

// ---- the clay lamp of the contacts
const lamp = await io.read(join(from, "diya.glb"));
for (const mesh of lamp.getRoot().listMeshes()) mesh.setExtras({ part: mesh.listPrimitives()[0].getMaterial().getName() });
await lamp.transform(prune({ keepExtras: true, keepAttributes: true }), weld(), meshopt({ encoder: MeshoptEncoder, level: "high", quantizePosition: 14, quantizeNormal: 10, quantizeColor: 8 }));
const diya = write("diya", "glb.gz", gzipSync(await io.writeBinary(lamp), { level: 9 }));

// ---- the pictures: every one in two sizes
const pictures = {};
for (const file of readdirSync(join(from, "web")).filter((f) => f.endsWith(".webp") && !f.endsWith("-half.webp")).sort()) {
  const name = file.slice(0, -5);
  pictures[name] = [write(name, "webp", readFileSync(join(from, "web", file))), write(`${name}-half`, "webp", readFileSync(join(from, "web", `${name}-half.webp`)))];
}
const light = JSON.parse(readFileSync(join(from, "light.json"), "utf8"));
writeFileSync(manifest, `// Written by scripts/street-assets.mjs: the files of the street in /3d, by content, so browsers can keep them.
export const STREET = Object.freeze({
${Object.entries({ mesh: street, way: { ...way, ...light.way }, diya, scale: light.scale, lamps: light.lamps, sun: light.sun }).map(([k, v]) => `  ${k}: ${JSON.stringify(v)},`).join("\n")}
  pictures: {
${Object.entries(pictures).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join("\n")}
  },
});
`);
const sum = (i) => Object.values(pictures).reduce((n, p) => n + p[i].bytes, 0);
console.log(`street: ${Math.round(triangles)} triangles, GLB ${(glb.length / 1024).toFixed(0)} KB, ${(street.bytes / 1024).toFixed(0)} KB packed; way ${(way.bytes / 1024).toFixed(0)} KB; clay lamp ${(diya.bytes / 1024).toFixed(1)} KB; pictures ${(sum(0) / 1024).toFixed(0)} KB large, ${(sum(1) / 1024).toFixed(0)} KB small`);
