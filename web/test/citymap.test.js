// The city map: everything it draws comes from VIGILIA itself, unknown is always named, nothing is called safe,
// and every word it shows has Kannada.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { buildingKey, cityStyle, legend, PLACE_KEY, roadColour, TRIP_KEY, VIEWS } from "../src/ui/citymap-style.js";
import { MODES } from "../src/route/trip.js";
import { KN, KN_PATTERNS } from "../src/i18n-kn.js";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const ORIGIN = "http://127.0.0.1:5050";
const BOUNDS = [77.46, 12.83, 77.78, 13.14];
/** Every combination the page can ask for. */
const OPTIONS = VIEWS.flatMap((view) => [false, true].flatMap((names) => [false, true].flatMap((threeD) => ["all", "mapped"].map((heights) => [view, { names, threeD, heights }]))));

test("the map fetches nothing from other servers: no outside tiles, fonts or pictures", () => {
  for (const [view, options] of OPTIONS) {
    const style = cityStyle(ORIGIN, BOUNDS, view, options);
    if (options.names) assert.equal(style.glyphs, `${ORIGIN}/models/citymap/fonts/{fontstack}/{range}.pbf`, "letters only from VIGILIA's own files");
    else assert.equal(style.glyphs, undefined);
    assert.equal(style.sprite, undefined);
    for (const source of Object.values(style.sources)) for (const url of source.tiles ?? []) assert.ok(url.startsWith(`${ORIGIN}/models/citymap/`), url);
    assert.doesNotMatch(JSON.stringify(style), /https?:\/\/(?!127\.0\.0\.1:5050|www\.openstreetmap\.org\/copyright)/);
  }
  const page = readFileSync(join(web, "src/pages/nearby.js"), "utf8");
  assert.doesNotMatch(page, /https?:\/\//, "the page script names no outside address");
  assert.match(page, /setWorkerUrl\("\/vendor\/maplibre\//);
});

test("the page fits the strict security header: no inline style or script", () => {
  const html = readFileSync(join(web, "nearby.html"), "utf8");
  assert.doesNotMatch(html, /\sstyle="/);
  assert.doesNotMatch(html, /<script>(?!<\/script>)/);
  for (const src of html.matchAll(/<script[^>]*src="([^"]+)"/g)) assert.ok(src[1].startsWith("/"), src[1]);
  assert.doesNotMatch(readFileSync(join(web, "src/pages/nearby.js"), "utf8"), /style="/);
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
  const words = [...VIEWS.flatMap((v) => legend(v)), ...PLACE_KEY, ...TRIP_KEY, ...buildingKey("all"), ...buildingKey("mapped")].map(([, w]) => w).join(" ");
  assert.doesNotMatch(words, /\b(safe|unsafe|danger\w*|risk\w*|crime)\b/i);
  const page = readFileSync(join(web, "src/pages/nearby.js"), "utf8").replace(/\/\/.*$/gm, "");
  for (const [, text] of page.matchAll(/"([A-Z][^"\\\n]{3,})"/g)) assert.doesNotMatch(text, /\b(?:is|are|looks|seems) (?:safe|dangerous)\b/i, text);
});

test("every word the map shows has Kannada", () => {
  const known = (text) => text in KN || KN_PATTERNS.some(([p]) => p.test(text));
  const strings = new Set();
  const html = readFileSync(join(web, "nearby.html"), "utf8").replace(/<(script|style)[\s\S]*?<\/\1>/g, "").replace(/<title>([^<]*) · VIGILIA<\/title>/, "<title>$1</title>");
  for (const m of html.matchAll(/>([^<>]+)</g)) {
    const text = m[1].replace(/\s+/g, " ").trim();
    if (/[a-z]{3}/i.test(text)) strings.add(text);
  }
  for (const m of html.matchAll(/(?:aria-label|placeholder)="([^"]+)"/g)) strings.add(m[1]);
  for (const view of VIEWS) for (const [, w] of legend(view)) strings.add(w);
  for (const [, w] of [...PLACE_KEY, ...TRIP_KEY, ...buildingKey("all"), ...buildingKey("mapped")]) strings.add(w);
  for (const w of Object.values(MODES)) strings.add(w);
  const page = readFileSync(join(web, "src/pages/nearby.js"), "utf8");
  for (const [, text] of page.matchAll(/\bt\("([^"]+)"\)/g)) strings.add(text);
  for (const [, text] of page.matchAll(/(?:far|long|none): "([^"]+)"/g)) strings.add(text);
  for (const [, text] of page.matchAll(/status\("(?:map|me|trip)", "([^"]+)"\)/g)) strings.add(text);
  strings.add("OpenStreetMap data until 2026-12-28");
  strings.add("On this device only · ±12 m");
  strings.add("Recording · ±12 m");
  strings.add("Mapped as lit: 12% of the way; unknown: 80%. The map cannot tell whether a lamp works.");
  const missing = [...strings].filter((s) => !known(s));
  assert.deepEqual(missing, []);
});

test("the menu has one map: the city map and the nearest help on one page, and /map leads there", () => {
  const shell = readFileSync(join(web, "src/ui/shell.js"), "utf8");
  assert.match(shell, /\["nearby", "\/nearby", "Map"/);
  assert.equal((shell.match(/^  \["[a-z]+", "\/(?:map|nearby)"/gm) ?? []).length, 1, "only one map in the menu");
  const hosting = JSON.parse(readFileSync(join(web, "..", "firebase.json"), "utf8")).hosting;
  assert.ok(hosting.redirects.some((r) => r.source === "/map" && r.destination === "/nearby"));
  const page = readFileSync(join(web, "nearby.html"), "utf8");
  for (const id of ["citymap", "places", "locate", "pick", "trip", "tilt"]) assert.match(page, new RegExp(`id="${id}"`), id);
  for (const kind of ["hospital", "police", "pharmacy", "metro", "bus_stop"]) assert.match(page, new RegExp(`data-kind="${kind}"`), kind);
  assert.doesNotMatch(page, /leaflet/i, "no second map engine, and no map pictures from outside");
});

test("every view is a valid MapLibre style (checked with MapLibre's own style rules)", async () => {
  const { validateStyleMin } = await import("@maplibre/maplibre-gl-style-spec");
  for (const [view, options] of OPTIONS) assert.deepEqual(validateStyleMin(cityStyle(ORIGIN, BOUNDS, view, options)).map((e) => e.message), [], `${view} ${JSON.stringify(options)}`);
});

test("the tiles start at a zoom where the whole city fits, so the first view is never empty", () => {
  const page = readFileSync(join(web, "src/pages/nearby.js"), "utf8");
  const pageMin = Number(page.match(/minZoom: (\d+)/)[1]);
  assert.ok(cityStyle(ORIGIN, BOUNDS).sources.city.minzoom <= pageMin);
  const builder = readFileSync(join(web, "..", "src/vigilia/data/citymap.py"), "utf8");
  assert.equal(Number(builder.match(/^MIN_ZOOM, MAX_ZOOM = (\d+), (\d+)/m)[1]), cityStyle(ORIGIN, BOUNDS).sources.city.minzoom);
});

test("buildings without a mapped height are never drawn like mapped ones", () => {
  for (const heights of ["all", "mapped"]) {
    const [[mapped], [unmapped, words]] = buildingKey(heights);
    assert.notEqual(mapped, unmapped);
    assert.match(words, /^Height not mapped/);
    const layers = cityStyle(ORIGIN, BOUNDS, "streets", { threeD: true, heights }).layers;
    const raised = layers.find((l) => l.id === "building-3d");
    assert.deepEqual(raised.filter, heights === "mapped" ? ["==", ["get", "mapped"], 1] : ["has", "h"]);
    assert.equal(raised.paint["fill-extrusion-color"][0], "match", "colour by mapped or not");
  }
});
