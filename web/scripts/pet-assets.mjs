// Makes the files the website loads for the pets, from what Blender and scripts/pets/pictures.py wrote:
//
//   node scripts/pet-assets.mjs            all pets that have been exported
//   node scripts/pet-assets.mjs dog        only these
//
// assets/exports/pets/<kind>.glb               → web/3d/pet-<kind>.<hash>.glb.gz (meshopt, gzip)
// assets/exports/pets/<kind>-<picture>.webp    → web/3d/pet-<kind>-<picture>.<hash>.webp
// and the list of them all in src/three/pet-assets.js. The old files of the same names go.
//
// Unlike the street, the pets keep their texture coordinates, their clips and three shapes of the mouth.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { NodeIO, PropertyType } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, meshopt, prune, resample, weld } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(web, "..", "assets", "exports", "pets");
const to = join(web, "3d");
const manifest = join(web, "src", "three", "pet-assets.js");
const KINDS = ["dog", "cat", "rabbit", "otter", "parrot", "owl"];

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });
const list = existsSync(manifest) ? JSON.parse(readFileSync(manifest, "utf8").match(/Object\.freeze\((\{[\s\S]*\})\);/)?.[1] ?? "{}") : {};

function write(name, ending, bytes) {
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 8), file = `${name}.${hash}.${ending}`;
  for (const old of readdirSync(to)) if (old !== file && new RegExp(`^${name}\\.[0-9a-f]{8}\\.${ending.replaceAll(".", "\\.")}$`).test(old)) rmSync(join(to, old));
  writeFileSync(join(to, file), bytes);
  return { url: `/3d/${file}`, bytes: bytes.length };
}

/** The bones that are moved and not only turned. */
const MOVING = new Set(["hips", "tongue"]);

/** The mixer keeps a bone at rest when a clip has no channel for it, so channels at rest can go. */
function dropStillChannels(root) {
  for (const animation of root.listAnimations()) {
    for (const channel of animation.listChannels()) {
      const path = channel.getTargetPath(), node = channel.getTargetNode();
      const values = channel.getSampler().getOutput().getArray();
      const rest = path === "rotation" ? node.getRotation() : path === "scale" ? node.getScale() : node.getTranslation();
      const still = values.every((v, i) => Math.abs(v - rest[i % rest.length]) < 6e-4);
      if (path !== "scale" && path !== "weights" && !still && (path === "rotation" || MOVING.has(node.getName()))) continue;
      channel.getSampler().dispose();
      channel.dispose();
    }
  }
}

const wanted = process.argv.slice(2).length ? process.argv.slice(2) : KINDS.filter((k) => existsSync(join(from, `${k}.glb`)));
for (const kind of wanted) {
  const source = join(from, `${kind}.glb`);
  if (!existsSync(source)) throw new Error(`${source} is missing. Run scripts/pets/${kind}.py -- export in Blender first.`);
  const document = await io.read(source), root = document.getRoot();
  dropStillChannels(root);
  // materials without content are all alike and would be merged: the mesh says itself which part it is
  for (const mesh of root.listMeshes()) mesh.setExtras({ ...mesh.getExtras(), part: mesh.listPrimitives()[0].getMaterial().getName() });
  await document.transform(
    dedup(),
    prune({ keepLeaves: true, keepExtras: true, keepAttributes: true }),
    weld(),
    resample({ tolerance: 8e-4 }),
    meshopt({ encoder: MeshoptEncoder, level: "high", quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 14, quantizeColor: 8, quantizeWeight: 8, quantizeGeneric: 8, quantizationVolume: "scene" }),
    dedup({ propertyTypes: [PropertyType.SKIN, PropertyType.ACCESSOR] }),
  );
  const glb = await io.writeBinary(document);
  const entry = { model: write(`pet-${kind}`, "glb.gz", gzipSync(glb, { level: 9 })), pictures: {} };
  for (const file of readdirSync(from).filter((f) => f.startsWith(`${kind}-`) && f.endsWith(".webp") && !f.endsWith("-half.webp")).sort()) {
    const name = file.slice(kind.length + 1, -5).replace(/-color$/, "");
    entry.pictures[name] = [write(`pet-${kind}-${name}`, "webp", readFileSync(join(from, file))), write(`pet-${kind}-${name}-half`, "webp", readFileSync(join(from, file.replace(/\.webp$/, "-half.webp"))))];
  }
  list[kind] = entry;
  let triangles = 0;
  for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) triangles += p.getIndices().getCount() / 3;
  const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
  console.log(`${kind}: ${Math.round(triangles)} triangles, ${root.listAnimations().length} clips, GLB ${kb(glb.length)} → ${kb(entry.model.bytes)}; pictures ${Object.entries(entry.pictures).map(([n, p]) => `${n} ${kb(p[0].bytes)}/${kb(p[1].bytes)}`).join(", ")}`);
}

const ordered = Object.fromEntries(KINDS.filter((k) => list[k]).map((k) => [k, list[k]]));
writeFileSync(manifest, `// Written by scripts/pet-assets.mjs: the files of the pets in /3d, by content, so browsers can keep them.
// Pictures come in two sizes: [large, small].
export const PETS = Object.freeze(${JSON.stringify(ordered, null, 2)});
`);
