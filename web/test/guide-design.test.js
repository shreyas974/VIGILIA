// The warm redesign and the Guide's wiring, checked from the source files (no browser): warm
// tokens in both themes, 44px controls, reduced motion, the landing page's E2E ids, and the Guide
// modules staying away from the network, logs and Gemini.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(web, path), "utf8");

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
  const block = css.slice(start, css.indexOf("\n}", start));
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2].toLowerCase()]));
}

test("the tokens are warm, and text and actions keep AA contrast in light and dark", () => {
  const css = read("src/ui/design.css");
  const light = tokens(css, ":root {");
  const dark = tokens(css, ':root[data-theme="dark"] {');
  for (const [name, t] of [["light", light], ["dark", dark]]) {
    assert.ok(contrast(t.ink, t.sky) >= 7, `${name}: ink on page`);
    assert.ok(contrast(t["ink-2"], t.sky) >= 4.5, `${name}: secondary text on page`);
    assert.ok(contrast("#ffffff", t.blue) >= 4.5, `${name}: white on the main action`);
    assert.ok(contrast("#ffffff", t.danger) >= 4.5, `${name}: white on emergency red`);
    assert.ok(contrast(t["blue-link"], t.sky) >= 4.5, `${name}: links on page`);
    assert.ok(contrast(t.clay, t.sky) >= 3, `${name}: clay emphasis on page`);
  }
  // Warm, not periwinkle: the page is warmer (more red than blue) and the main action is not blue.
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  assert.ok(rgb(light.sky)[0] > rgb(light.sky)[2], "light page is warm");
  assert.ok(rgb(dark.sky)[0] > rgb(dark.sky)[2], "dark page is warm");
  assert.ok(rgb(light.blue)[2] < rgb(light.blue)[1], "the main action is green, not blue");
  assert.ok(rgb(light.danger)[0] > 150 && rgb(light.danger)[2] < 60, "emergency red is red");
  assert.doesNotMatch(css, /#1f4fe0|#dde7fb/i, "the old periwinkle tokens are gone");
  // The system dark theme repeats the dark tokens.
  const system = tokens(css, ':root:not([data-theme="light"]) {');
  for (const key of ["sky", "ink", "blue", "danger", "clay"]) assert.equal(system[key], dark[key], `system dark ${key}`);
});

test("guide controls are at least 44px and motion stops for reduced motion", () => {
  const css = read("src/ui/guide.css");
  for (const m of css.matchAll(/min-(?:height|width):\s*(\d+)px/g)) assert.ok(Number(m[1]) >= 44, `control ${m[0]}`);
  assert.match(css, /\.guide-card[^{]*\{[^}]*min-height:\s*(\d{3}|[5-9]\d)px/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.guide-mic/);
  assert.match(css, /@media \(max-width: \d+px\)/, "a phone layout");
  assert.match(css, /:focus-visible/);
});

test("the landing page keeps the E2E ids, loads the guide and never says demo", () => {
  const html = read("index.html");
  for (const id of ["hero-start", "nav-start", "nav-login", "close-start", "research-table", "guide"]) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.match(html, /id="hero-start"[^>]*href="\/signup"|href="\/signup"[^>]*id="hero-start"/);
  assert.match(html, /src\/ui\/guide\.css/);
  assert.match(html, /tel:112/);
  assert.doesNotMatch(html.replace(/<!--[\s\S]*?-->/g, ""), /demo/i);
  assert.doesNotMatch(html, /\sstyle="/, "no inline styles (CSP style-src 'self')");
});

test("the signed-in pages load the guide styles and the overview has a guide entry", () => {
  assert.match(read("src/ui/layout.css"), /^(\/\*[\s\S]*?\*\/\s*)?@import url\("guide\.css"\);/, "layout.css imports guide.css first");
  for (const page of ["app", "session", "contacts", "nearby", "activity", "settings", "help", "research"]) {
    assert.match(read(`${page}.html`), /src\/ui\/layout\.css/, page);
  }
  assert.match(read("app.html"), /data-guide-entry/);
});

test("the guide modules never reach the network, logs, Firebase or Gemini", () => {
  for (const file of ["intents.js", "speech.js", "strings.js", "controller.js", "panel.js", "icons.js"]) {
    const code = read(`src/guide/${file}`);
    assert.doesNotMatch(code, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|firebase|log\.js|localStorage|indexedDB/i, file);
  }
  // The assistant hands nothing from the guide to the typed Gemini chat.
  const assistant = read("src/ui/assistant.js");
  assert.doesNotMatch(assistant, /heard[^\n]*ask\(|ask\([^)]*heard|transcript[^\n]*sendMessage/);
});

test("voice is off on the session page and stops when the page is hidden", () => {
  const panel = read("src/guide/panel.js");
  assert.match(panel, /pagehide/);
  assert.match(panel, /visibilitychange/);
  assert.match(panel, /sessions/);
  assert.match(panel, /vigiliaSession/);
  assert.match(panel, /lang=/, "the status says which language it is in");
  assert.match(panel, /aria-live|role="status"/);
});
