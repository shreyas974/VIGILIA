// The pet's play: its acts, what it answers, what it says, its tour, and where its bubble may never be.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { ACTS, PARTS } from "../src/three/acts.js";
import { BOOKS, bookOf } from "../src/ui/flipbook.js";
import { MANY, PLAYS, TOO_MANY, TRICKS, createMemory, nextPlay, partAt, react } from "../src/ui/pet-life.js";
import { ANSWERS, JOKES, createTeller } from "../src/ui/pet-lines.js";
import { PETS } from "../src/ui/pets.js";
import { PLACES, TOURS, WORDS, offerFor, placeBeside } from "../src/ui/tours.js";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(web, path), "utf8");
const KANNADA = /[ಀ-೿]/;

test("every act starts and ends at rest, uses known parts, and is short", () => {
  for (const [name, [seconds, play]] of Object.entries(ACTS)) {
    assert.ok(seconds > 0.5 && seconds <= 6, name);
    for (const kind of PETS) for (const k of [0, 0.25, 0.5, 0.75, 0.9999]) {
      const a = Object.fromEntries(PARTS.map((part) => [part, 0]));
      play(a, k, k * seconds, kind);
      assert.deepEqual(Object.keys(a).filter((part) => !PARTS.includes(part)), [], name);
      assert.ok(Object.values(a).every(Number.isFinite), `${name} ${k}`);
      if (["hop", "breathe", "butterfly", "peek"].includes(name) || (k !== 0 && k !== 0.9999)) continue;
      const off = Object.entries(a).filter(([part, v]) => Math.abs(["turn", "yaw"].includes(part) ? Math.sin(v) : v) > 0.12);
      assert.deepEqual(off, [], `${name} jumps at ${k ? "its end" : "its start"}`);
    }
  }
});

test("every pet has its own play and tricks, all of which exist, also as pictures", () => {
  for (const pet of PETS) {
    for (const name of [...PLAYS[pet], ...TRICKS[pet]]) assert.ok(name in ACTS, `${pet} ${name}`);
    for (const name of Object.keys(BOOKS)) for (const file of [`${pet}-${name}.webp`, `${pet}-${name}-collars.webp`]) {
      const path = join(web, "img/companions/books", file);
      assert.ok(existsSync(path), file);
      assert.ok(statSync(path).size < 130 * 1024, `${file} is too heavy`);
    }
  }
  for (const name of Object.keys(BOOKS)) assert.equal(BOOKS[name].seconds, ACTS[name][0], `${name} is another length in the pictures`);
  assert.equal(bookOf("giggle"), "laugh");
  assert.equal(bookOf("nonsense"), null);
  const memory = createMemory();
  let before = null;
  for (let i = 0; i < 40; i++) {
    const now = nextPlay("cat", memory, () => (i % 7) / 7);
    assert.notEqual(now, before, "the same twice in a row");
    before = now;
  }
});

test("it answers what a person does: nose, belly, ears, a quick hand, and too much poking", () => {
  assert.deepEqual([partAt(0.5, 0.37), partAt(0.5, 0.75), partAt(0.3, 0.1), partAt(0.7, 0.4)], ["nose", "belly", "ears", "head"]);
  let memory = createMemory();
  assert.deepEqual(react({ type: "press", part: "nose" }, memory, "dog", 0), { act: "sneeze", say: "nose" });
  assert.equal(react({ type: "press", part: "belly" }, createMemory(), "dog", 0).act, "giggle");
  assert.deepEqual(react({ type: "press", part: "head" }, createMemory(), "dog", 0), { act: "tilt", say: "joke" });
  memory = createMemory();
  const acts = Array.from({ length: TOO_MANY }, (_, i) => react({ type: "press", part: "belly" }, memory, "owl", i * 200).act);
  assert.equal(acts[MANY - 1], "dizzy");
  assert.equal(acts[TOO_MANY - 1], "cry");
  assert.equal(react({ type: "press", part: "belly" }, memory, "owl", 5000).act, "giggle", "it forgets quickly");
  assert.equal(react({ type: "rush" }, memory, "cat", 10_000).act, "bat");
  assert.equal(react({ type: "rush" }, memory, "cat", 12_000), null, "not startled all the time");
  assert.equal(react({ type: "lonely" }, memory, "dog", 0).act, "sad");
  assert.equal(react({ type: "lonely" }, memory, "dog", 0), null, "sad once, not again and again");
  assert.equal(react({ type: "nonsense" }, memory, "dog", 0), null);
});

test("every line is in both languages, short, and none promises safety or jokes about danger", () => {
  const lines = [...Object.values(JOKES).flat(), ...Object.values(ANSWERS).flat()];
  for (const [en, kn] of [...lines, ...Object.values(WORDS)]) {
    assert.match(kn, KANNADA, en);
    assert.ok(en.length < 110, en);
    assert.doesNotMatch(en, /\bsafe|safety|danger|help request|police|follow(ed|ing) you|attack|112|emergency|scream/i, en);
  }
  for (const pet of PETS) assert.ok(JOKES[pet].length >= 5, pet);
  const next = createTeller(() => 0), heard = JOKES.owl.map(() => next("joke", "owl")[0]);
  assert.equal(new Set(heard).size, JOKES.owl.length, "every joke once before one comes again");
  assert.equal(next("nonsense", "owl"), null);
});

test("the tours follow the need, stop only where a pet may be, and every stop exists on its page", () => {
  const html = Object.fromEntries(Object.entries(PLACES).map(([page, path]) => [page, read(path === "/" ? "index.html" : `${path.slice(1)}.html`)])), shell = read("src/ui/shell.js");
  for (const [id, { name, stops, visitor }] of Object.entries(TOURS)) {
    assert.match(name[1], KANNADA);
    assert.ok(stops.length >= 2 && stops.length <= 9, id);
    for (const { page, at, say, go } of stops) {
      assert.ok(page in PLACES, `${id}: no pet on ${page}`);
      assert.equal(page === "front", Boolean(visitor), id);
      assert.match(say[1], KANNADA, say[0]);
      if (go) assert.match(go[2], KANNADA);
      for (const one of at.split(", ")) {
        const [, kind, value] = one.split(" > ").at(-1).match(/([#.]|\[aria-labelledby=)([\w-]+)/);
        const there = kind === "#" ? `id="${value}"` : kind === "." ? new RegExp(`class="[^"]*\\b${value}\\b`) : `aria-labelledby="${value}"`;
        assert.ok(there instanceof RegExp ? there.test(html[page]) : html[page].includes(there) || shell.includes(there), `${id}: ${one} is not on ${page}`);
      }
    }
  }
  assert.deepEqual(offerFor("front"), ["what", "keeps", "proof", "round"]);
  assert.equal(offerFor("home", { accepted: 0 })[0], "people", "without a contact who accepted, that comes first");
  assert.equal(offerFor("home", { accepted: 2 })[0], "walk");
  assert.equal(offerFor("home", null)[0], "walk", "unknown is not the same as none");
});

test("the bubble stands beside the pet, on the screen, and never on a way to get help", () => {
  const view = { left: 0, top: 0, right: 1000, bottom: 700 }, size = { width: 300, height: 120 };
  const box = (at) => ({ ...at, right: at.left + size.width, bottom: at.top + size.height }), apart = (a, b) => a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom;
  const near = { left: 880, right: 968, top: 580, bottom: 668 }, free = placeBeside(near, size, view);
  assert.equal(free.side, "above");
  const help = { left: 700, right: 990, top: 440, bottom: 560 }, moved = placeBeside(near, size, view, [help]);
  assert.ok(apart(box(moved), help) && apart(box(moved), near));
  assert.ok(moved.left >= 0 && moved.top >= 0 && box(moved).right <= 1000 && box(moved).bottom <= 700);
  assert.equal(placeBeside(near, size, view, [{ left: 0, right: 1000, top: 0, bottom: 700 }]), null, "no room: it stays away");
  assert.match(read("src/ui/guide.js"), /MUST_STAY_FREE = '\.danger, a\[href\^="tel:"\]/);
});

test("play stops for what matters", () => {
  const life = read("src/ui/pet-life.js"), users = readdirSync(join(web, "src/pages")).filter((name) => /enliven|guide\.js|mountStage|mountDock/.test(read(`src/pages/${name}`)));
  assert.deepEqual(users.sort(), ["assistant.js", "home.js", "landing.js"], "no page of a journey brings a pet to life");
  assert.match(life, /dialog\[open\].*\.inbox-banner/, "no joke while somebody asks for help");
  assert.match(life, /const free = \(\) => doing === "idle"/, "what the assistant does comes first");
});
