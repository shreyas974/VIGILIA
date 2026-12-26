/**
 * Loads the models. The files are GLB with meshopt compression inside gzip; the browser unpacks them, so
 * nothing but plain JavaScript runs (the security policy has no WebAssembly). Each file is fetched once and
 * kept as bytes; every caller gets nodes of its own, because a scene moves them, changes them and in the
 * end throws them away.
 */
import { GLTFLoader, MeshoptDecoder } from "/vendor/three/three.js";
import { ASSETS } from "./assets.js";

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const files = new Map();

async function unpack(buffer) {
  const head = new Uint8Array(buffer, 0, 2);
  if (head[0] !== 0x1f || head[1] !== 0x8b) return buffer; // a host that already unpacked it
  return new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

async function download(name, onBytes) {
  const response = await fetch(ASSETS[name].url);
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  if (!onBytes || !response.body) return unpack(await response.arrayBuffer());
  const parts = [];
  const reader = response.body.getReader();
  for (let step = await reader.read(); !step.done; step = await reader.read()) {
    parts.push(step.value);
    onBytes(step.value.length);
  }
  return unpack(await new Blob(parts).arrayBuffer());
}

function fetchModel(name, onBytes) {
  if (files.has(name)) onBytes?.(ASSETS[name].bytes);
  else {
    const file = download(name, onBytes);
    file.catch(() => files.delete(name)); // a failed download may be tried again
    files.set(name, file);
  }
  return files.get(name);
}

/** A fresh glTF of one model from the list in assets.js. */
export const loadModel = async (name) => loader.parseAsync(await fetchModel(name), "");

/** Fetches several models side by side, with one progress value from 0 to 1. */
export function fetchModels(names, onProgress) {
  const total = names.reduce((sum, name) => sum + ASSETS[name].bytes, 0);
  let have = 0;
  const bytes = (count) => onProgress?.(Math.min(1, (have += count) / total));
  return Promise.all(names.map((name) => fetchModel(name, bytes)));
}
