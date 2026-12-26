// The harbour behind the pages: places, labels, quality levels, pictures and the lists the build writes.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { SCENES, graph } from "../scripts/graph.mjs";
import { sceneFeeling, sceneMood } from "../src/companion/mood.js";
import { sunTimes } from "../src/environment/sun.js";
import { ASSETS } from "../src/three/assets.js";
import { GRAPH } from "../src/three/graph.js";
import { GATES, COMMAND, PLACES, STATIONS, VIEWS, closeUps } from "../src/three/places.js";
import { PETS } from "../src/three/pet-assets.js";
import { SETTINGS, createGovernor, firstLevel, isSoftware } from "../src/three/quality.js";
import { STREET } from "../src/three/street-assets.js";
import { arrange } from "../src/ui/spots.js";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(web, path), "utf8");
const pages = readdirSync(web).filter((name) => name.endsWith(".html"));
/** The keys of STATES in three/keeper.js, read from the file: it needs three.js, which runs only in a browser. */
const STATES = [...read("src/three/keeper.js").match(/export const STATES = Object\.freeze\(\{([\s\S]*?)\n\}\);/)[1].matchAll(/^\s{2}(\w+):/gm)].map((m) => m[1]);

test("every page that shows the harbour has a still picture of it for each time of day and shape", () => {
  const css = ["harbour.css", "band.css", "companion.css"].map((name) => read(`src/ui/${name}`)).join("\n");
  const named = [...css.matchAll(/\/img\/harbour\/([\w-]+\.webp)/g)].map((m) => m[1]);
  for (const name of named) assert.ok(existsSync(join(web, "img/harbour", name)), `${name} is missing: run npm run stills`);
  const views = new Set(pages.flatMap((page) => [...read(page).matchAll(/data-still="(\w+)"/g)].map((m) => m[1])));
  assert.ok(views.size >= 11, [...views].join(" "));
  for (const view of views) for (const sky of ["day", "gold", "night"]) for (const shape of ["wide", "tall"]) assert.ok(named.includes(`${view}-${sky}-${shape}.webp`), `${view} ${sky} ${shape}`);
  const used = new Set([...named, ...pages.flatMap((page) => [...read(page).matchAll(/\/img\/harbour\/([\w-]+\.webp)/g)].map((m) => m[1]))]);
  for (const name of readdirSync(join(web, "img/harbour"))) assert.ok(used.has(name), `${name} is not used any more`);
});

test("every signed-in page is a place in the harbour, and says so before the first paint", () => {
  const places = read("src/ui/place.js").match(/const PLACE = (\{[^}]*\})/)[1];
  for (const [, page, view] of places.matchAll(/(\w+): "(\w+)"/g)) assert.ok(VIEWS[view], `${page} → ${view}`);
  for (const page of pages.filter((name) => /<body class="app/.test(read(name)) && !["offline.html", "conversation.html"].includes(name))) {
    const html = read(page);
    assert.match(html, /<html lang="en" data-scene="real">/, page);
    assert.match(html, /<div class="scene(?: band)?" data-still="\w+" aria-hidden="true"><\/div>/, `${page}: the scene is decoration for a screen reader`);
    assert.match(html, /harbour\.css/, page);
  }
});

test("cameras and places are complete", () => {
  const pose = (p, name) => {
    for (const key of ["from", "to"]) assert.ok(p[key].length === 3 && p[key].every(Number.isFinite), `${name}.${key}`);
    assert.ok(p.fov > 10 && p.fov < 80, name);
  };
  for (const [set, group] of Object.entries({ PLACES, GATES, COMMAND, VIEWS })) for (const [name, place] of Object.entries(group)) for (const shape of ["wide", "tall"]) if (place[shape]) pose(place[shape], `${set}.${name}.${shape}`);
  for (const [name, { post }] of Object.entries(VIEWS)) {
    assert.equal(post.length, 4, name);
    pose(closeUps(post).face.wide, `${name}.face`);
    pose(closeUps(post).talk.tall, `${name}.talk`);
  }
  assert.ok(Object.values(STATIONS).every((s) => s.length === 4));
});

test("the landing page's clock never runs backwards, whenever it is opened", () => {
  // story() is read from the file: its module needs three.js
  const code = read("src/three/tour.js"), body = code.slice(code.indexOf("export function story"), code.indexOf("/**\n * @param host element for the canvas")).replace("export ", "");
  const story = new Function("sunTimes", `const HOUR = 3600000, DAY = 24 * HOUR; ${body}; return story;`)(sunTimes);
  for (let h = 0; h < 24; h += 0.75) {
    const times = Object.values(story(new Date(Date.parse("2026-12-26T00:00:00+05:30") + h * 3600000))).map(Number);
    for (let i = 1; i < times.length; i += 1) assert.ok(times[i] >= times[i - 1], `opened at ${h}: step ${i}`);
    assert.ok(times.at(-1) - times[0] < 36 * 3600000);
  }
});

test("labels never overlap, stay inside their part of the page and leave the page's buttons free", () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  for (let round = 0; round < 200; round += 1) {
    const area = { left: 300, top: 90, right: 300 + 400 + random() * 700, bottom: 90 + 300 + random() * 500 };
    const items = [...Array(7)].map((_, i) => ({ id: `s${i}`, x: area.left + random() * (area.right - area.left), y: area.top + random() * (area.bottom - area.top), w: 80 + random() * 90, h: 36 }));
    const avoid = [{ x: area.right - 150, y: area.top, w: 150, h: 48 }];
    const placed = [...arrange(items, area, { avoid })].map(([id, at]) => ({ ...at, w: items.find((i) => i.id === id).w, h: 36 }));
    for (const [i, box] of placed.entries()) {
      const hair = 1e-6; // of a pixel, for rounding
      assert.ok(box.x >= area.left - hair && box.x + box.w <= area.right + hair && box.y >= area.top - hair && box.y + box.h <= area.bottom + hair, JSON.stringify({ box, area }));
      for (const other of [...placed.slice(i + 1), ...avoid]) assert.ok(!overlap(box, other));
    }
  }
  assert.equal(arrange([{ id: "a", x: 50, y: 50, w: 90, h: 36 }], { left: 0, top: 0, right: 80, bottom: 80 }).size, 0, "what does not fit is left out");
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
  const listed = [...Object.values(ASSETS), STREET.mesh, STREET.way, ...Object.values(STREET.pictures).flat(), ...pets].map(({ url }) => url);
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
  for (const [name, { url }] of Object.entries(ASSETS)) assert.ok(size(url) < (name === "harbour" ? 320 : 200), `${name} ${Math.round(size(url))} KB`);
  for (const [name, { model, pictures }] of Object.entries(PETS)) {
    assert.ok(size(model.url) < 340, `${name} ${Math.round(size(model.url))} KB`);
    for (const [picture, [large, small]] of Object.entries(pictures)) assert.ok(size(large.url) < 460 && size(small.url) < 150, `${name} ${picture}`);
  }
  for (const name of readdirSync(join(web, "img/harbour"))) assert.ok(size(`img/harbour/${name}`) < 160, name);
});
