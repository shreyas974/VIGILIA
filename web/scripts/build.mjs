// Prepares `web/` for Firebase Hosting (run before `firebase deploy` and the emulators):
//
// - vendor/firebase/: the Firebase web SDK's ES module builds from node_modules, with their imports
//   of www.gstatic.com rewritten to the local copies, so the app loads nothing from other sites;
// - models/: the browser models and the Bengaluru places file from the data folder
//   (`processed/web_models`, written by vigilia.sound.web_export, vigilia.route.web_export and
//   vigilia.data.bengaluru). Neither folder is committed;
// - each page's modulepreload list, and the version of the offline page in sw.js.

import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { graph, later } from "./graph.mjs";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const repo = join(web, "..");
const dataRoot = process.env.VIGILIA_DATA_DIR ?? join(repo, "data");
const sdk = join(web, "node_modules", "firebase");
const MODULES = ["firebase-app.js", "firebase-auth.js", "firebase-firestore.js", "firebase-app-check.js"];
const MODELS = ["route_web.json", "bengaluru_places.json", "bengaluru_areas.json", "yamnet_web.json", "yamnet_web.bin", "bengaluru_walk.bin.gz", "bengaluru_transport.json"];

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

// three.js for the companions and the street: only the parts in scripts/three-entry.js, in one small file.
const threeOut = join(web, "vendor", "three");
rmSync(threeOut, { recursive: true, force: true }); // written only by this script
mkdirSync(threeOut, { recursive: true });
const three = await build({
  entryPoints: [join(web, "scripts", "three-entry.js")],
  outfile: join(threeOut, "three.js"),
  bundle: true,
  minify: true,
  format: "esm",
  target: ["chrome110", "safari16.4", "firefox115"],
  legalComments: "linked",
  metafile: true,
});
const threeVersion = JSON.parse(readFileSync(join(web, "node_modules", "three", "package.json"), "utf8")).version;
writeFileSync(join(threeOut, "VERSION"), `${threeVersion}\n`);
console.log(`three.js ${threeVersion}: ${Math.round(Object.values(three.metafile.outputs).find((o) => o.entryPoint).bytes / 1024)} KB`);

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

// MapLibre for the city map (npm "maplibre-gl", BSD-3-Clause): the build for strict security headers, with its
// worker as a file of this site. The map pieces are VIGILIA's own (vigilia.data.citymap), copied below.
const maplibreSrc = join(web, "node_modules", "maplibre-gl", "dist");
const maplibreOut = join(web, "vendor", "maplibre");
mkdirSync(maplibreOut, { recursive: true });
for (const name of ["maplibre-gl-csp.js", "maplibre-gl-csp-worker.js"]) writeFileSync(join(maplibreOut, name), readFileSync(join(maplibreSrc, name), "utf8").replace(/\n\/\/# sourceMappingURL=.*$/m, ""));
copyFileSync(join(maplibreSrc, "maplibre-gl.css"), join(maplibreOut, "maplibre-gl.css"));
copyFileSync(join(maplibreSrc, "LICENSE.txt"), join(maplibreOut, "LICENSE.txt"));
writeFileSync(join(maplibreOut, "VERSION"), `${JSON.parse(readFileSync(join(maplibreSrc, "..", "package.json"), "utf8")).version}\n`);

const models = join(web, "models");
mkdirSync(models, { recursive: true });
const missing = [];
for (const name of MODELS) {
  const source = join(dataRoot, "processed", "web_models", name);
  if (existsSync(source)) copyFileSync(source, join(models, name));
  else missing.push(name);
}
copyFileSync(join(repo, "docs", "models", "engine_v1.json"), join(models, "engine_v1.json")); // engine settings
const small = join(repo, "docs", "models", "browser"); // movement, short forecasts and the concern rules
for (const name of readdirSync(small)) copyFileSync(join(small, name), join(models, name));
const citymapSrc = join(dataRoot, "processed", "web_models", "citymap");
const citymapOut = join(models, "citymap");
rmSync(citymapOut, { recursive: true, force: true }); // written only by this script
if (existsSync(join(citymapSrc, "manifest.json"))) {
  cpSync(citymapSrc, citymapOut, { recursive: true });
  const about = JSON.parse(readFileSync(join(citymapSrc, "manifest.json"), "utf8"));
  console.log(`city map: ${about.tiles.count} tiles, OpenStreetMap data until ${about.source.osm_data_until}`);
} else console.log("city map: not built (python -m vigilia.data.citymap); the City map page says so");
console.log(`vendored Firebase ${version}; models copied: ${MODELS.length - missing.length}/${MODELS.length} (+ engine and forecast settings)`);
if (missing.length) console.log(`missing (the app runs without them, with those features off): ${missing.join(", ")}`);

// Module preloads: each page lists every module its script imports, so the browser fetches them all in
// one round. Written into each page between the modulepreload markers.
const EAGER = new Set(["/src/firebase.js"]); // dynamic imports worth fetching early
let preloaded = 0;
for (const page of readdirSync(web).filter((name) => name.endsWith(".html"))) {
  const path = join(web, page);
  const html = readFileSync(path, "utf8");
  const entry = html.match(/<script type="module" src="([^"]+)"><\/script>/)?.[1];
  if (!entry) continue;
  const modules = graph(web, entry);
  for (const target of later(web, entry)) if (EAGER.has(target)) graph(web, target, modules);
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

