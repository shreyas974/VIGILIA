// Prepares `web/` for Firebase Hosting (run before `firebase deploy` and the emulators):
//
// - vendor/firebase/: the Firebase web SDK's ES module builds from node_modules, with their imports
//   of www.gstatic.com rewritten to the local copies, so the app loads nothing from other sites;
// - models/: the browser models and the Bengaluru places file from the data folder
//   (`processed/web_models`, written by vigilia.sound.web_export, vigilia.route.web_export and
//   vigilia.data.bengaluru). Neither folder is committed;
// - each page's modulepreload list, and the version of the offline page in sw.js.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const repo = join(web, "..");
const dataRoot = process.env.VIGILIA_DATA_DIR ?? join(repo, "data");
const sdk = join(web, "node_modules", "firebase");
const MODULES = ["firebase-app.js", "firebase-auth.js", "firebase-firestore.js", "firebase-ai.js", "firebase-app-check.js"];
const MODELS = ["route_web.json", "bengaluru_places.json", "bengaluru_areas.json", "yamnet_web.json", "yamnet_web.bin"];

if (!existsSync(sdk)) {
  console.error("Run `npm install` in web/ first (the Firebase web SDK is a dev dependency).");
  process.exit(1);
}
const version = JSON.parse(readFileSync(join(sdk, "package.json"), "utf8")).version;
const vendor = join(web, "vendor", "firebase");
mkdirSync(vendor, { recursive: true });
const remote = new RegExp(`https://www\\.gstatic\\.com/firebasejs/${version.replaceAll(".", "\\.")}/`, "g");
for (const name of MODULES) {
  const code = readFileSync(join(sdk, name), "utf8").replace(remote, "./").replace(/\n\/\/# sourceMappingURL=.*$/m, "");
  if (code.includes("https://www.gstatic.com/firebasejs/")) throw new Error(`${name} still imports from gstatic`);
  writeFileSync(join(vendor, name), code);
}
writeFileSync(join(vendor, "VERSION"), `${version}\n`);

// three.js for the 3D glass V (npm "three"; only the browser build and one lighting add-on).
const threeSrc = join(web, "node_modules", "three");
if (existsSync(threeSrc)) {
  const threeOut = join(web, "vendor", "three");
  mkdirSync(threeOut, { recursive: true });
  for (const name of ["three.core.js", "three.module.js"]) copyFileSync(join(threeSrc, "build", name), join(threeOut, name));
  const room = readFileSync(join(threeSrc, "examples", "jsm", "environments", "RoomEnvironment.js"), "utf8").replace(/from ['"]three['"]/g, "from './three.module.js'");
  writeFileSync(join(threeOut, "RoomEnvironment.js"), room);
  writeFileSync(join(threeOut, "VERSION"), `${JSON.parse(readFileSync(join(threeSrc, "package.json"), "utf8")).version}\n`);
} else console.log("three.js is not installed (npm install in web/): the V stays a flat illustration");

// Leaflet for the street maps (npm "leaflet"; the ES module build and its stylesheet). The map
// images themselves come from OpenStreetMap's tile servers.
const leafletSrc = join(web, "node_modules", "leaflet", "dist");
if (!existsSync(leafletSrc)) {
  console.error("Run `npm install` in web/ first (Leaflet is a dev dependency).");
  process.exit(1);
}
const leafletOut = join(web, "vendor", "leaflet");
mkdirSync(leafletOut, { recursive: true });
writeFileSync(join(leafletOut, "leaflet.js"), readFileSync(join(leafletSrc, "leaflet-src.esm.js"), "utf8").replace(/\n\/\/# sourceMappingURL=.*$/m, ""));
copyFileSync(join(leafletSrc, "leaflet.css"), join(leafletOut, "leaflet.css"));
writeFileSync(join(leafletOut, "VERSION"), `${JSON.parse(readFileSync(join(leafletSrc, "..", "package.json"), "utf8")).version}\n`);

const models = join(web, "models");
mkdirSync(models, { recursive: true });
const missing = [];
for (const name of MODELS) {
  const source = join(dataRoot, "processed", "web_models", name);
  if (existsSync(source)) copyFileSync(source, join(models, name));
  else missing.push(name);
}
copyFileSync(join(repo, "docs", "models", "engine_v1.json"), join(models, "engine_v1.json")); // tuned engine settings
console.log(`vendored Firebase ${version}; models copied: ${MODELS.length - missing.length}/${MODELS.length} (+ engine settings)`);
if (missing.length) console.log(`missing (the app runs without them, with those features off): ${missing.join(", ")}`);

// Module preloads: each page lists every module its script imports (and the 3D V it loads at once,
// where it has one), so the browser fetches them all in one round instead of discovering them one
// import at a time. Written into each page between the modulepreload markers.
const STATIC_IMPORT = /(?:^|[\s;}])(?:import|export)\b[^;"'`]*?\bfrom\s*["']([^"']+)["']|(?:^|[\s;])import\s*["']([^"']+)["']/g;
const DYNAMIC_IMPORT = /\bimport\(\s*["']([^"']+)["']\s*\)/g;
const EAGER = new Set(["/src/three/vglass.js", "/src/firebase.js"]); // dynamic imports worth fetching early
const resolveUrl = (from, spec) => (spec.startsWith("/") ? spec : posix.normalize(posix.join(posix.dirname(from), spec)));
function graph(entry, seen = new Set()) {
  if (seen.has(entry)) return seen;
  const file = join(web, entry);
  if (!existsSync(file)) return seen;
  seen.add(entry);
  const code = readFileSync(file, "utf8");
  for (const m of code.matchAll(STATIC_IMPORT)) {
    const spec = m[1] ?? m[2];
    if (spec.startsWith(".") || spec.startsWith("/")) graph(resolveUrl(entry, spec), seen);
  }
  return seen;
}
let preloaded = 0;
for (const page of readdirSync(web).filter((name) => name.endsWith(".html"))) {
  const path = join(web, page);
  const html = readFileSync(path, "utf8");
  const entry = html.match(/<script type="module" src="([^"]+)"><\/script>/)?.[1];
  if (!entry) continue;
  const modules = graph(entry);
  for (const m of readFileSync(join(web, entry), "utf8").matchAll(DYNAMIC_IMPORT)) {
    const target = resolveUrl(entry, m[1]);
    if (EAGER.has(target)) graph(target, modules);
  }
  modules.delete(entry);
  const block = `<!-- modulepreload: written by web/scripts/build.mjs -->\n${[...modules].sort().map((m) => `<link rel="modulepreload" href="${m}">`).join("\n")}\n<!-- /modulepreload -->`;
  const marked = /<!-- modulepreload: written by web\/scripts\/build\.mjs -->[\s\S]*?<!-- \/modulepreload -->/;
  const next = marked.test(html) ? html.replace(marked, block) : html.replace(`<script type="module" src="${entry}"></script>`, `${block}\n<script type="module" src="${entry}"></script>`);
  if (next !== html) writeFileSync(path, next);
  preloaded += modules.size;
}
console.log(`module preloads: ${preloaded} across the pages`);

// The offline page: a new version whenever one of its files changes, so devices fetch it again.
const offline = createHash("sha256");
for (const name of ["offline.html", "src/ui/offline.css", "img/favicon.svg"]) offline.update(readFileSync(join(web, name), "utf8").replaceAll("\r\n", "\n"));
const offlineVersion = offline.digest("hex").slice(0, 12);
const worker = join(web, "sw.js");
const workerCode = readFileSync(worker, "utf8");
const versioned = workerCode.replace(/const VERSION = "[^"]*";/, `const VERSION = "${offlineVersion}";`);
if (versioned !== workerCode) writeFileSync(worker, versioned);
console.log(`offline page: version ${offlineVersion}`);

