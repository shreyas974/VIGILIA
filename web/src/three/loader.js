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

async function download(file, onBytes) {
  const response = await fetch(file.url);
  if (!response.ok) throw new Error(`${file.url}: ${response.status}`);
  if (!onBytes || !response.body) return unpack(await response.arrayBuffer());
  const parts = [];
  const reader = response.body.getReader();
  for (let step = await reader.read(); !step.done; step = await reader.read()) {
    parts.push(step.value);
    onBytes(step.value.length);
  }
  return unpack(await new Blob(parts).arrayBuffer());
}

/** The unpacked bytes of one file { url, bytes }; every file is fetched once. */
export function fetchFile(file, onBytes) {
  if (files.has(file.url)) onBytes?.(file.bytes);
  else {
    const loading = download(file, onBytes);
    loading.catch(() => files.delete(file.url)); // a failed download may be tried again
    files.set(file.url, loading);
  }
  return files.get(file.url);
}

/** A fresh glTF from unpacked bytes. */
export const readModel = (bytes) => loader.parseAsync(bytes, "");

/** A fresh glTF of one model from the list in assets.js. */
export const loadModel = async (name) => readModel(await fetchFile(ASSETS[name]));

/** Fetches several models side by side, with one progress value from 0 to 1. */
export function fetchModels(names, onProgress) {
  const total = names.reduce((sum, name) => sum + ASSETS[name].bytes, 0);
  let have = 0;
  const bytes = (count) => onProgress?.(Math.min(1, (have += count) / total));
  return Promise.all(names.map((name) => fetchFile(ASSETS[name], bytes)));
}
