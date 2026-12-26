// The street behind the pages: places, cameras, quality levels, pictures and the lists the build writes.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { SCENES, graph } from "../scripts/graph.mjs";
import { sceneFeeling, sceneMood } from "../src/companion/mood.js";
import { sunTimes } from "../src/environment/sun.js";
import { between } from "../src/three/follow.js";
import { GRAPH } from "../src/three/graph.js";
import { BANDS, GATES, LANDING, MEET, PRACTICE, STOPS, closeUps } from "../src/three/places.js";
import { PETS } from "../src/three/pet-assets.js";
import { SETTINGS, createGovernor, firstLevel, isSoftware } from "../src/three/quality.js";
import { STREET } from "../src/three/street-assets.js";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(web, path), "utf8");
const pages = readdirSync(web).filter((name) => name.endsWith(".html"));
/** The keys of STATES in three/pet.js, read from the file: it needs three.js, which runs only in a browser. */
const STATES = [...read("src/three/pet.js").match(/export const STATES = Object\.freeze\(\{([\s\S]*?)\n\}\);/)[1].matchAll(/^\s{2}(\w+):/gm)].map((m) => m[1]);

test("every page that shows the street has a still picture of it for each time of day and shape", () => {
  const css = read("src/ui/stills.css"), rules = css.split("\n").filter((line) => line.includes("url("));
  const named = rules.map((line) => line.match(/\/img\/street\/([\w-]+\.webp)/)[1]);
  for (const name of named) assert.ok(existsSync(join(web, "img/street", name)), `${name} is missing: run npm run stills`);
  const has = (view, band) => assert.equal(rules.filter((line) => line.includes(band ? `.scene.band[data-still="${view}"]` : `.scene:not(.band)[data-still="${view}"]`)).length, 6, view);
  for (const page of pages) for (const [, band, view] of read(page).matchAll(/class="scene( band)?" data-still="(\w+)"/g)) {
    has(view, Boolean(band));
    assert.match(read(page), /ui\/stills\.css/, page);
  }
  for (const stop of Object.keys(STOPS)) has(stop, false); // the overview changes it from stop to stop
  const used = new Set([...named, ...pages.flatMap((page) => [...read(page).matchAll(/\/img\/street\/([\w-]+\.webp)/g)].map((m) => m[1]))]);
  for (const name of readdirSync(join(web, "img/street"))) assert.ok(used.has(name), `${name} is not used any more`);
});

test("every signed-in page is a place on the street, and says so before the first paint", () => {
  const places = read("src/ui/place.js").match(/const PLACE = (\{[^}]*\})/)[1];
  for (const [, page, view] of places.matchAll(/(\w+): "(\w+)"/g)) for (const shape of ["low", "small"]) assert.ok(BANDS[shape][view], `${page} → ${view}`);
  for (const page of pages.filter((name) => /<body class="app/.test(read(name)) && !["offline.html", "conversation.html"].includes(name))) {
    const html = read(page);
    assert.match(html, /<html lang="en" data-scene="real">/, page);
    assert.match(html, /<div class="scene(?: band)?" data-still="\w+" aria-hidden="true"><\/div>/, `${page}: the scene is decoration for a screen reader`);
    assert.match(html, /street\.css/, page);
  }
});

test("cameras and places are complete", () => {
  const pose = (p, name) => {
    for (const key of ["from", "to"]) assert.ok(p[key].length === 3 && p[key].every(Number.isFinite), `${name}.${key}`);
    assert.ok(p.fov > 10 && p.fov < 80, name);
  };
  for (const [set, group] of Object.entries({ STOPS, MEET, LANDING, PRACTICE, GATES, low: BANDS.low, small: BANDS.small })) for (const [name, stop] of Object.entries(group)) {
    pose(stop, `${set}.${name}`);
    assert.ok(STATES.includes(stop.mood), `${set}.${name}: ${stop.mood}`);
    const { near, face } = closeUps(stop);
    pose(near, `${set}.${name}.near`);
    pose(face, `${set}.${name}.face`);
  }
  const listed = (page, key) => [...read(page).matchAll(new RegExp(`${key}="(\\w+)"`, "g"))].map((m) => m[1]);
  assert.deepEqual(listed("app.html", "data-stop").filter((name) => !STOPS[name]), []);
  assert.deepEqual(listed("index.html", "data-place").filter((name) => name !== "practice" && !LANDING[name]), []);
  for (const step of listed("index.html", "data-street-step")) assert.ok(PRACTICE[step], step);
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

test("the landing page's clock never runs backwards, whenever it is opened", () => {
  // story() is read from the file: its module needs three.js
  const code = read("src/three/landing.js"), body = code.slice(code.indexOf("export function story"), code.indexOf("/**\n * @param sections")).replace("export ", "");
  const story = new Function("sunTimes", `const HOUR = 3600000, DAY = 24 * HOUR; ${body}; return story;`)(sunTimes);
  for (let h = 0; h < 24; h += 0.75) {
    const times = Object.values(story(new Date(Date.parse("2026-12-26T00:00:00+05:30") + h * 3600000))).map(Number);
    for (let i = 1; i < times.length; i += 1) assert.ok(times[i] >= times[i - 1], `opened at ${h}: step ${i}`);
    assert.ok(times.at(-1) - times[0] < 36 * 3600000);
  }
});

test("everything the Guide and the small companion can do has a pose in the scene", () => {
  assert.ok(STATES.length >= 16, STATES.join(" "));
  const guide = [null, { phase: "listening" }, { phase: "emergency" }, { phase: "choose", speaking: true }, { phase: "choose", thinking: true }, { phase: "choose", message: "choose" }, { phase: "blocked" }, { phase: "result", selected: "walk" }, { phase: "result", selected: "nearby" }, { phase: "choose", message: "done" }, { phase: "choose" }];
  for (const state of guide) assert.ok(sceneMood(state) === null || STATES.includes(sceneMood(state)), JSON.stringify(state));
  assert.equal(sceneMood({ phase: "emergency", speaking: true }), "warning", "danger comes before everything but listening");
  for (const mood of ["petted", "dizzy", "celebrate", "worried", "sleep", "yawn"]) assert.ok(STATES.includes(sceneFeeling(mood)), mood);
  for (const mood of ["idle", "calm", "typing", "unknown"]) assert.equal(sceneFeeling(mood), null, mood);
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
  const pets = Object.values(PETS).flatMap(({ model, pictures }) => [model, ...Object.values(pictures).flat()]);
  const listed = [STREET.mesh, STREET.way, STREET.diya, ...Object.values(STREET.pictures).flat(), ...pets].map(({ url }) => url);
  for (const url of listed) assert.ok(existsSync(join(web, url)), `${url}: run npm run assets`);
  assert.deepEqual(readdirSync(join(web, "3d")).filter((name) => !listed.includes(`/3d/${name}`)), [], "an old file was left behind");
  const wanted = new Set();
  for (const file of readdirSync(join(web, "src/three"))) for (const [, names] of read(`src/three/${file}`).matchAll(/import \{([^}]*)\} from "\/vendor\/three\/three\.js"/g)) for (const n of names.split(",")) if (n.trim()) wanted.add(n.trim().split(/\s+as\s+/)[0]);
  const entry = read("scripts/three-entry.js"), given = new Set([...entry.matchAll(/export \{([^}]*)\}/g)].flatMap(([, names]) => names.split(",").map((n) => n.trim().split(/\s+as\s+/).pop()).filter(Boolean)));
  assert.deepEqual([...wanted].filter((n) => !given.has(n)), [], "not in scripts/three-entry.js");
  assert.deepEqual([...given].filter((n) => !wanted.has(n)), [], "in scripts/three-entry.js but unused");
});

test("the 3D files stay small", () => {
  const size = (path) => statSync(join(web, path)).size / 1024;
  assert.ok(size(STREET.mesh.url) + size(STREET.way.url) < 2300, "the street");
  for (const [name, { model, pictures }] of Object.entries(PETS)) {
    assert.ok(size(model.url) < 340, `${name} ${Math.round(size(model.url))} KB`);
    for (const [picture, [large, small]] of Object.entries(pictures)) assert.ok(size(large.url) < 460 && size(small.url) < 150, `${name} ${picture}`);
  }
  for (const name of readdirSync(join(web, "img/street"))) assert.ok(size(`img/street/${name}`) < 160, name);
});
