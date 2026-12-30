// The look of the pages, checked from the source files: contrast in both looks, control sizes, reduced motion, and what
// has to be on every page whatever happens.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { STEP_TEXT } from "../src/ui/journey.js";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(web, path), "utf8");
const pages = readdirSync(web).filter((name) => name.endsWith(".html"));

/** WCAG relative luminance and contrast of two #rrggbb colours. */
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
function tokens(css, selector) {
  const start = css.indexOf(selector);
  assert.ok(start >= 0, `${selector} block`);
  const hex = (value) => (value[0] === "#" ? value.toLowerCase() : `#${value.match(/\d+/g).map((n) => Number(n).toString(16).padStart(2, "0")).join("")}`);
  return Object.fromEntries([...css.slice(start, css.indexOf("\n}", start)).matchAll(/--([\w-]+):\s*(#[0-9a-f]{6}|rgb\(\d+ \d+ \d+\));/gi)].map((m) => [m[1], hex(m[2])]));
}

test("text and actions keep AA contrast in both looks", () => {
  const css = read("src/ui/design.css"), light = tokens(css, ":root {"), dark = { ...light, ...tokens(css, ':root[data-theme="dark"] {') };
  for (const [name, t] of [["light", light], ["dark", dark]]) {
    assert.ok(contrast(t.ink, t.sky) >= 7, `${name}: text on the page`);
    assert.ok(contrast(t["ink-2"], t.sky) >= 4.5, `${name}: secondary text on the page`);
    assert.ok(contrast(t["on-accent"], t.blue) >= 4.5, `${name}: words on the main action`);
    assert.ok(contrast("#ffffff", t.danger) >= 4.5, `${name}: white on emergency red`);
    assert.ok(contrast(t["blue-link"], t.sky) >= 4.5, `${name}: links on the page`);
  }
});

test("Call 112 is on every page that a person can stand on, and never needs a script", () => {
  for (const name of ["index.html", "login.html", "signup.html", "offline.html"]) assert.match(read(name), /tel:112|call 112/i, name);
  assert.match(read("src/ui/quick-help.js"), /href="tel:112"/);
  assert.match(read("session.html"), /href="tel:112"/);
});

test("no click handler can return false by accident, which would cancel the click (it once did for Call 112)", () => {
  for (const folder of ["src/ui", "src/pages", "src/session", "src/assistant"]) for (const name of readdirSync(join(web, folder))) {
    if (name.endsWith(".js")) assert.doesNotMatch(read(`${folder}/${name}`), /\.on(click|submit|change|input|keydown) = (async )?\([^)]*\) => [^{\n]*(===|!==|&&|\|\|)/, `${folder}/${name}`);
  }
});

test("no page has inline styles or scripts, and none calls itself a demo", () => {
  for (const name of pages) {
    const html = read(name).replace(/<!--[\s\S]*?-->/g, "");
    assert.doesNotMatch(html, /\sstyle="|<script>|\son\w+="/, name);
    assert.doesNotMatch(html, /\bdemo\b/i, name);
  }
});

test("the front page keeps its headline, its entry points and its limits", () => {
  const html = read("index.html");
  assert.match(html, /<h1[^>]*><span>A light on<\/span> <em>the way home<\/em><\/h1>/);
  assert.match(html, /href="\/session" id="hero-start"/);
  assert.match(html, /not an emergency service/);
  const hero = html.slice(html.indexOf('class="hero"'), html.indexOf('class="talk"'));
  assert.match(hero, /href="tel:112"/, "112 stands beside the headline");
  assert.match(html, /Illustration · Not a real route/, "the street is not taken for a real place");
  const levels = [...html.slice(html.indexOf('class="track-levels"'), html.indexOf("</ol>")).matchAll(/<b>([^<]+)<\/b><\/button>/g)].map((m) => m[1]);
  assert.deepEqual(levels, STEP_TEXT.map(([name]) => name), "the five levels, named as on a journey");
  for (const text of ["Never called for you", "Only people who accepted your invitation", "Movement only, never a chance of danger"]) assert.ok(html.includes(text), text);
});

test("the assistant's own files never reach the network, except the client on this computer", () => {
  for (const file of ["answers.js", "state.js", "panel.js"]) assert.doesNotMatch(read(`src/assistant/${file}`), /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|firebase|localStorage|indexedDB/i, file);
  const client = read("src/assistant/client.js");
  assert.deepEqual([...new Set([...client.matchAll(/https?:\/\/[^\s"'`/]+/g)].map((m) => m[0]))], ["http://127.0.0.1:5260", "http://127.0.0.1:5160"]);
});
