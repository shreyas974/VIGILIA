// The 3D pictures (the clay companion and the street): a drawn picture first, loaded late, never on the
// pages of a journey, and nothing in the three.js bundle that is not used.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { graph } from "../scripts/graph.mjs";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(web, path), "utf8");
const pages = readdirSync(web).filter((name) => name.endsWith(".html"));
const entry = (page) => read(page).match(/<script type="module" src="([^"]+)">/)?.[1];

test("every 3D picture has a drawn one on the page before it", () => {
  const front = read("index.html"), css = read("src/ui/front.css");
  assert.match(front, /id="hero-pet"><div class="hero-still"><\/div>/);
  assert.match(front, /class="street-stage" aria-hidden="true"><div class="street-still"><\/div>/);
  let first = 0; // what the front page loads before anybody scrolls, in one look: at most 400 KB of pictures
  for (const name of ["dog-hero", "dog-hero-dark", "street", "street-dark"]) {
    assert.ok(css.includes(`/img/companions/${name}.webp`), name);
    first += statSync(join(web, `img/companions/${name}.webp`)).size;
  }
  assert.ok(first < 400 * 1024, `${first} bytes`);
  assert.match(read("src/ui/stage.js"), /still\.innerHTML = petPicture\([\s\S]*wants3d\(\)/, "the Overview and the companion's page show the picture before the figure");
  for (const page of pages.filter((name) => read(name).includes('class="gate"'))) {
    assert.match(read(page), /class="peek" data-pet-art="(idle|resting)" aria-hidden="true"><span class="clay"[^>]*><img src="\/img\/companions\/dog-\1\.webp" width="520" height="520" alt="">/, page);
    assert.doesNotMatch([...graph(web, entry(page))].join(), /three|stage/, `${page}: a picture, never 3D`);
  }
});

test("no page waits for three.js: it comes later, and only where a picture is", () => {
  for (const page of pages) {
    if (entry(page)) assert.ok(![...graph(web, entry(page))].some((module) => /three/.test(module)), page);
    assert.doesNotMatch(read(page), /modulepreload" href="[^"]*three/, page);
  }
  const users = readdirSync(join(web, "src"), { recursive: true }).map(String).filter((name) => name.endsWith(".js") && /import\(["'][^"']*three\//.test(read(`src/${name}`))).map((name) => name.replaceAll("\\", "/"));
  assert.deepEqual(users.sort(), ["pages/landing.js", "ui/stage.js"], "not on the pages of a journey");
  for (const page of pages) if ([...graph(web, entry(page) ?? "none")].includes("/src/ui/stage.js")) assert.ok(["app.html", "assistant.html"].includes(page), `${page}: live only on the front page, the Overview and the companion's page`);
  for (const name of users) assert.match(read(`src/${name}`), /wants3d\(\)/, `${name}: switched off means off`);
});

test("the pictures stand still when the system or the person asks for it", () => {
  const plain = ["clay.js", "acts.js"]; // shapes and surfaces, and where a part is at a moment: nothing moves by itself there
  for (const name of plain) assert.doesNotMatch(read(`src/three/${name}`), /requestAnimationFrame|setInterval|setTimeout|performance\.now|Date\.now/, name);
  for (const name of [...readdirSync(join(web, "src/three")).filter((file) => !plain.includes(file)).map((file) => `src/three/${file}`), "src/ui/flipbook.js", "src/ui/pet-life.js", "src/ui/guide.js", "src/ui/motion.js", "src/ui/stage.js"]) {
    assert.match(read(name), /stillness\(\)/, name);
    assert.doesNotMatch(read(name), /matchMedia\("\(prefers-reduced-motion/, `${name} would miss the choice in Settings`);
  }
});

test("the three.js bundle holds exactly what the pictures use", () => {
  const names = (code, pattern) => [...code.matchAll(pattern)].flatMap(([, list]) => list.split(",").map((n) => n.trim()).filter(Boolean));
  const wanted = new Set(readdirSync(join(web, "src/three")).flatMap((file) => names(read(`src/three/${file}`), /import \{([^}]*)\} from "\/vendor\/three\/three\.js"/g)));
  assert.deepEqual(names(read("scripts/three-entry.js"), /export \{([^}]*)\}/g).sort(), [...wanted].sort());
});
