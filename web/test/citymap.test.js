// The city map: everything it draws comes from VIGILIA itself, unknown is always named, nothing is called safe,
// and every word it shows has Kannada.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { cityStyle, legend, PLACE_KEY, roadColour, VIEWS } from "../src/ui/citymap-style.js";
import { KN, KN_PATTERNS } from "../src/i18n-kn.js";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const ORIGIN = "http://127.0.0.1:5050";
const BOUNDS = [77.46, 12.83, 77.78, 13.14];

test("the map fetches nothing from other servers: no outside tiles, fonts or pictures", () => {
  for (const view of VIEWS) {
    const style = cityStyle(ORIGIN, BOUNDS, view);
    assert.equal(style.glyphs, undefined);
    assert.equal(style.sprite, undefined);
    for (const source of Object.values(style.sources)) for (const url of source.tiles ?? []) assert.ok(url.startsWith(`${ORIGIN}/models/citymap/`), url);
    assert.doesNotMatch(JSON.stringify(style), /https?:\/\/(?!127\.0\.0\.1:5050|www\.openstreetmap\.org\/copyright)/);
  }
  const page = readFileSync(join(web, "src/pages/citymap.js"), "utf8");
  assert.doesNotMatch(page, /https?:\/\//, "the page script names no outside address");
  assert.match(page, /setWorkerUrl\("\/vendor\/maplibre\//);
});

test("the page fits the strict security header: no inline style or script", () => {
  const html = readFileSync(join(web, "map.html"), "utf8");
  assert.doesNotMatch(html, /\sstyle="/);
  assert.doesNotMatch(html, /<script>(?!<\/script>)/);
  for (const src of html.matchAll(/<script[^>]*src="([^"]+)"/g)) assert.ok(src[1].startsWith("/"), src[1]);
  assert.doesNotMatch(readFileSync(join(web, "src/pages/citymap.js"), "utf8"), /style="/);
});

test("lighting and pavements always show 'nothing mapped' as its own colour, never as 'no'", () => {
  for (const view of ["lighting", "sidewalk"]) {
    const rows = legend(view).map(([, words]) => words);
    assert.ok(rows.some((w) => /^Nothing mapped/.test(w)), view);
    const colour = roadColour(view);
    assert.equal(colour[0], "match");
    assert.notEqual(colour.at(-1), colour[4], "unknown is not drawn like 'not lit' or 'no pavement'");
  }
});

test("nothing on the map calls a place safe or dangerous", () => {
  const words = [...VIEWS.flatMap((v) => legend(v)), ...PLACE_KEY].map(([, w]) => w).join(" ");
  assert.doesNotMatch(words, /\b(safe|unsafe|danger\w*|risk\w*|crime)\b/i);
  const page = readFileSync(join(web, "src/pages/citymap.js"), "utf8").replace(/\/\/.*$/gm, "");
  for (const [, text] of page.matchAll(/"([A-Z][^"\\\n]{3,})"/g)) assert.doesNotMatch(text, /\b(?:is|are|looks|seems) (?:safe|dangerous)\b/i, text);
});

test("every word the map shows has Kannada", () => {
  const known = (text) => text in KN || KN_PATTERNS.some(([p]) => p.test(text));
  const strings = new Set();
  const html = readFileSync(join(web, "map.html"), "utf8").replace(/<(script|style)[\s\S]*?<\/\1>/g, "").replace(/<title>([^<]*) · VIGILIA<\/title>/, "<title>$1</title>");
  for (const m of html.matchAll(/>([^<>]+)</g)) {
    const text = m[1].replace(/\s+/g, " ").trim();
    if (/[a-z]{3}/i.test(text)) strings.add(text);
  }
  for (const m of html.matchAll(/(?:aria-label|placeholder)="([^"]+)"/g)) strings.add(m[1]);
  for (const view of VIEWS) for (const [, w] of legend(view)) strings.add(w);
  for (const [, w] of PLACE_KEY) strings.add(w);
  const page = readFileSync(join(web, "src/pages/citymap.js"), "utf8");
  for (const [, text] of page.matchAll(/\bt\("([^"]+)"\)/g)) strings.add(text);
  for (const [, text] of page.matchAll(/(?:far|long|none): "([^"]+)"/g)) strings.add(text);
  for (const [, text] of page.matchAll(/status\("(?:map|me)", "([^"]+)"\)/g)) strings.add(text);
  strings.add("OpenStreetMap data until 2026-12-28");
  strings.add("On this device only · ±12 m");
  strings.add("Mapped as lit: 12% of the way; unknown: 80%. The map cannot tell whether a lamp works.");
  const missing = [...strings].filter((s) => !known(s));
  assert.deepEqual(missing, []);
});

test("the menu has the city map", () => {
  const shell = readFileSync(join(web, "src/ui/shell.js"), "utf8");
  assert.match(shell, /\["citymap", "\/map", "City map"/);
});

test("every view is a valid MapLibre style (checked with MapLibre's own style rules)", async () => {
  const { validateStyleMin } = await import("@maplibre/maplibre-gl-style-spec");
  for (const view of VIEWS) assert.deepEqual(validateStyleMin(cityStyle(ORIGIN, BOUNDS, view)).map((e) => e.message), [], view);
});

test("the tiles start at a zoom where the whole city fits, so the first view is never empty", () => {
  const page = readFileSync(join(web, "src/pages/citymap.js"), "utf8");
  const pageMin = Number(page.match(/minZoom: (\d+)/)[1]);
  assert.ok(cityStyle(ORIGIN, BOUNDS).sources.city.minzoom <= pageMin);
  const builder = readFileSync(join(web, "..", "src/vigilia/data/citymap.py"), "utf8");
  assert.equal(Number(builder.match(/^MIN_ZOOM, MAX_ZOOM = (\d+), (\d+)/m)[1]), cityStyle(ORIGIN, BOUNDS).sources.city.minzoom);
});
