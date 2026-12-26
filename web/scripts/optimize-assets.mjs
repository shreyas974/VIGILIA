// Makes the small GLB files the website loads from the full ones Blender exports.
//
//   node scripts/optimize-assets.mjs            all models
//   node scripts/optimize-assets.mjs otter      only these
//
// assets/exports/models/<name>.glb → web/3d/<name>.<hash>.glb.gz, plus the list in src/three/assets.js.
// Steps: remove duplicates and unused data, weld vertices, drop animation channels and keys that change
// nothing, store positions in 12 or 13 bits, normals and colours in 8 (KHR_mesh_quantization), then
// meshopt and gzip. The hosts do not compress GLB files, so the page unpacks the gzip itself
// (DecompressionStream) and decodes meshopt with plain JavaScript: the site's security policy has no
// WebAssembly. `gunzip` gives a normal GLB file that any viewer with meshopt support opens.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, meshopt, prune, resample, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(web, "..", "assets", "exports", "models");
const to = join(web, "3d");
const manifest = join(web, "src", "three", "assets.js");
const NAMES = ["harbour", "dashboard", "mark", "motion", "otter", "dog", "cat", "rabbit", "parrot", "owl"];

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });

const wanted = process.argv.slice(2).length ? process.argv.slice(2) : NAMES;
mkdirSync(to, { recursive: true });
const list = existsSync(manifest) ? JSON.parse(readFileSync(manifest, "utf8").match(/Object\.freeze\((\{[\s\S]*?\})\)/)?.[1] ?? "{}") : {};

for (const name of wanted) {
  const source = join(from, `${name}.glb`);
  if (!existsSync(source)) {
    console.error(`${name}: ${source} is missing. Run export_glb.py in Blender first.`);
    process.exitCode = 1;
    continue;
  }
  const document = await io.read(source);
  const root = document.getRoot();
  for (const mesh of root.listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      for (const semantic of primitive.listSemantics()) if (/^(TEXCOORD|TANGENT)/.test(semantic)) primitive.setAttribute(semantic, null);
    }
  }
  if (name === "motion") dropStillChannels(root);
  await document.transform(
    dedup(),
    prune({ keepLeaves: true, keepExtras: true, keepAttributes: true }),
    ...(name === "motion" ? [resample({ tolerance: 1.8e-3 })] : [weld()]),
    meshopt({ encoder: MeshoptEncoder, level: "high", quantizePosition: name === "harbour" ? 13 : 12, quantizeNormal: 8, quantizeColor: 8, quantizeWeight: 8 }),
  );
  const glb = await io.writeBinary(document);
  const bytes = gzipSync(glb, { level: 9 });
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 8);
  for (const old of readdirSync(to)) if (old.startsWith(`${name}.`) && /\.glb(\.gz)?$/.test(old)) rmSync(join(to, old));
  writeFileSync(join(to, `${name}.${hash}.glb.gz`), bytes);
  let triangles = 0;
  for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) triangles += (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3;
  list[name] = { url: `/3d/${name}.${hash}.glb.gz`, bytes: bytes.length };
  console.log(`${name}: ${Math.round(statSync(source).size / 1024)} KB → ${(bytes.length / 1024).toFixed(1)} KB, ${Math.round(triangles)} triangles, ${root.listAnimations().length} clips`);
}

/** The mixer keeps a bone at rest when a clip has no channel for it, so channels at rest can go. */
function dropStillChannels(root) {
  for (const animation of root.listAnimations()) {
    for (const channel of animation.listChannels()) {
      const path = channel.getTargetPath(), node = channel.getTargetNode();
      const values = channel.getSampler().getOutput().getArray();
      const rest = path === "rotation" ? node.getRotation() : path === "scale" ? node.getScale() : node.getTranslation();
      const still = values.every((v, i) => Math.abs(Math.abs(v) - Math.abs(rest[i % rest.length])) < 1e-3);
      if (path !== "scale" && !still && (path === "rotation" || node.getName() === "hips")) continue;
      channel.getSampler().dispose();
      channel.dispose();
    }
  }
}

const ordered = Object.fromEntries(NAMES.filter((n) => list[n]).map((n) => [n, list[n]]));
writeFileSync(manifest, `// Written by scripts/optimize-assets.mjs: the models in /3d, by content, so browsers can keep them.
export const ASSETS = Object.freeze(${JSON.stringify(ordered, null, 2)});
`);
