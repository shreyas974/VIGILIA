// The street behind the pages: places, cameras, quality levels, pictures and the lists the build writes.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { SCENES, graph } from "../scripts/graph.mjs";
import { between } from "../src/three/follow.js";
import { GRAPH } from "../src/three/graph.js";
import { PETS } from "../src/three/pet-assets.js";
import { CHAPTERS } from "../src/three/places.js";
import { SETTINGS, createGovernor, firstLevel, isSoftware } from "../src/three/quality.js";
import { STREET } from "../src/three/street-assets.js";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(web, path), "utf8");

test("the front page has a still picture for both shapes, and no picture is left over", () => {
  const css = read("src/ui/front.css") + read("src/ui/gate.css"), used = new Set([...css.matchAll(/\/img\/street\/([\w-]+\.webp)/g)].map((m) => m[1]));
  assert.deepEqual(readdirSync(join(web, "img/street")).sort(), [...used].sort());
});

test("every chapter of the front page has a camera, and every camera a chapter", () => {
  const places = [...read("index.html").matchAll(/data-place="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual([...places].sort(), Object.keys(CHAPTERS).sort());
  for (const [name, p] of Object.entries(CHAPTERS)) {
    for (const key of ["from", "to"]) assert.ok(p[key].length === 3 && p[key].every(Number.isFinite), `${name}.${key}`);
    assert.ok(p.fov > 10 && p.fov < 80, name);
  }
});

test("only the front page draws the street: no page of a journey waits for 3D", () => {
  for (const name of readdirSync(web).filter((file) => file.endsWith(".html") && file !== "index.html")) assert.doesNotMatch(read(name), /class="scene"|three\/world/, name);
});

test("the camera follows the page: it stands while a part is read and travels between two", () => {
  assert.deepEqual(between([0, 1, 2]), { active: 0, from: 0, to: null, share: 0 });
  assert.deepEqual(between([-1, 0, 1]), { active: 1, from: 1, to: null, share: 0 });
  let last = 0;
  for (let top = 0.9; top >= 0.1; top -= 0.05) {
    const at = between([top - 1, top]), way = at.to === null ? (at.from === 1 ? 1 : 0) : at.share;
    assert.ok(way >= last, `at ${top}`);
    last = way;
  }
  assert.equal(last, 1);
  assert.equal(between([-0.4, 0.6], true).to, null, "without motion it never stops half way");
});

test("the first graphics level fits the device", () => {
  assert.equal(firstLevel({ gpu: "ANGLE (Google, Vulkan (SwiftShader Device))" }), "off");
  assert.ok(isSoftware("Mesa llvmpipe"));
  assert.equal(firstLevel({ gpu: "ANGLE (NVIDIA GeForce RTX 5060 Ti)" }), "high");
  assert.equal(firstLevel({ gpu: "Adreno (TM) 740", touch: true, width: 660 }), "medium");
  assert.equal(firstLevel({ gpu: "Mali-G52", touch: true, width: 660 }), "low");
  assert.equal(firstLevel({ gpu: "ANGLE (NVIDIA GeForce RTX 5060 Ti)", saveData: true }), "low");
  assert.equal(firstLevel({ memory: 2 }), "low");
  assert.equal(firstLevel({}), "medium", "an unknown chip starts in the middle");
});

test("a slow device gets fewer pixels first, then a lower level, and never flickers between two", () => {
  const governor = createGovernor({ level: "high" }), changes = [];
  for (let i = 0; i < 45 * 12; i += 1) {
    const change = governor.frame(40);
    if (change) changes.push(change.level ?? change.scale);
  }
  assert.ok(typeof changes[0] === "number" && changes[0] < 1);
  assert.deepEqual(changes.filter((c) => typeof c === "string"), ["medium", "low"].slice(0, changes.filter((c) => typeof c === "string").length));
  assert.equal(governor.level === "high", false);
  const steady = createGovernor({ level: "medium" });
  for (let i = 0; i < 45 * 40; i += 1) assert.equal(steady.frame(16.7), null);
  assert.equal(steady.frame(5000), null, "a hidden tab is not a slow frame");
});

test("each level asks for no less than the one below it", () => {
  const order = ["low", "medium", "high", "ultra"].map((id) => SETTINGS[id]);
  for (let i = 1; i < order.length; i += 1) for (const key of Object.keys(order[0])) assert.ok(order[i][key] >= order[i - 1][key], `${key} at step ${i}`);
});

test("the build's lists are current: scene modules, models and the parts of three.js", () => {
  for (const name of SCENES) assert.deepEqual(GRAPH[name], [...graph(web, `/src/three/${name}.js`)].sort(), `${name}: run npm run build`);
  const listed = [STREET.mesh, STREET.way, ...Object.values(STREET.pictures).flat(), PETS.dog.model, ...Object.values(PETS.dog.pictures).flat()].map(({ url }) => url);
  for (const url of listed) assert.ok(existsSync(join(web, url)), `${url}: run npm run assets`);
  assert.deepEqual(readdirSync(join(web, "3d")).filter((name) => !listed.includes(`/3d/${name}`)), [], "an old file was left behind");
  const wanted = new Set();
  for (const file of readdirSync(join(web, "src/three"))) for (const [, names] of read(`src/three/${file}`).matchAll(/import \{([^}]*)\} from "\/vendor\/three\/three\.js"/g)) for (const n of names.split(",")) if (n.trim()) wanted.add(n.trim().split(/\s+as\s+/)[0]);
  const entry = read("scripts/three-entry.js"), given = new Set([...entry.matchAll(/export \{([^}]*)\}/g)].flatMap(([, names]) => names.split(",").map((n) => n.trim().split(/\s+as\s+/).pop()).filter(Boolean)));
  assert.deepEqual([...wanted].filter((n) => !given.has(n)), [], "not in scripts/three-entry.js");
  assert.deepEqual([...given].filter((n) => !wanted.has(n)), [], "in scripts/three-entry.js but unused");
});

test("the dog is only in the assistant, and never where somebody may need help quickly", () => {
  const shell = read("src/ui/shell.js");
  assert.match(shell, /NO_DOG = new Set\(\["journey", "help"\]\)/);
  assert.match(shell, /dog: !NO_DOG\.has\(page\)/);
  for (const name of readdirSync(join(web, "src/pages"))) if (name !== "assistant.js") assert.doesNotMatch(read(`src/pages/${name}`), /three\/companion|assistant\/dog|dog: true/, name);
  assert.match(read("src/assistant/panel.js"), /class="va-dog" aria-hidden="true"/, "decoration, not information");
  assert.ok(statSync(join(web, "img/assistant/dog.webp")).size < 60 * 1024);
});

test("the 3D files stay small", () => {
  const size = (path) => statSync(join(web, path)).size / 1024;
  assert.ok(size(STREET.mesh.url) + size(STREET.way.url) < 2300, "the street");
  for (const name of readdirSync(join(web, "img/street"))) assert.ok(size(`img/street/${name}`) < 160, name);
});
