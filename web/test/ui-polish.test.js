// Companion config, SVG gradient uniqueness, accessibility and layout polish checks.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { companionConversationHref, companionUrlFor } from "../src/ui/companion-config.js";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(web, path), "utf8");

test("COMPANION_URL is local on loopback/localhost and empty in production", () => {
  assert.equal(companionUrlFor("127.0.0.1"), "http://127.0.0.1:5160");
  assert.equal(companionUrlFor("[::1]"), "http://127.0.0.1:5160");
  assert.equal(companionUrlFor("localhost"), "http://127.0.0.1:5160");
  assert.equal(companionUrlFor("vigilia-skit.vercel.app"), "");
  assert.equal(companionUrlFor("vigilia-skit-2026.web.app"), "");
  assert.equal(
    companionConversationHref("http://127.0.0.1:5160", { pet: "cat", collar: "blue", name: "Milo" }),
    "http://127.0.0.1:5160/conversation?pet=cat&collar=blue&name=Milo",
  );
  assert.equal(
    companionConversationHref("https://companion.example.com/", { pet: "dog", collar: "green", name: "" }),
    "https://companion.example.com/conversation?pet=dog&collar=green",
  );
  assert.equal(companionConversationHref("", { pet: "dog", collar: "green" }), "");
});

test("shell renders solid logo V with no gradient and never duplicates #lg-b", () => {
  const shell = read("src/ui/shell.js");
  assert.match(shell, /export function logoHtml\(\)/);
  assert.doesNotMatch(shell, /linearGradient|id="lg-b"/, "solid V logo has no gradient or duplicate #lg-b id");
  assert.equal((shell.match(/\$\{logoHtml\(\)\}/g) ?? []).length, 2, "both topbar and rail call logoHtml()");
});

test("layout and accessibility polish rules are in place", () => {
  const design = read("src/ui/design.css");
  assert.match(design, /html\s*\{[^}]*scrollbar-gutter:\s*stable/);

  const appHtml = read("app.html");
  assert.doesNotMatch(appHtml, /id="inbox-banner"/, "empty #inbox-banner is kept out of the DOM until it has content");

  const guideCss = read("src/ui/guide.css");
  assert.match(guideCss, /\.guide-mic:disabled[\s\S]*?opacity:\s*0\.55/);
  assert.match(guideCss, /\.guide-mic:disabled[\s\S]*?cursor:\s*not-allowed/);

  const guidePanel = read("src/guide/panel.js");
  assert.match(guidePanel, /aria-describedby=/);
  assert.match(guidePanel, /voice\.retryInstall/);

  // floating, the Guide scrolls inside its window; on the overview it is part of the page and scrolls with it
  assert.match(read("src/ui/layout.css"), /\.assistant \{ position: fixed;[^}]*max-height: calc\(100dvh - 48px\)/);
  assert.match(read("src/ui/command.css"), /\.command \.assistant\.assistant-inline \{ position: static;[^}]*max-height: none;[^}]*overflow: visible/);
  const workspace = read("src/ui/workspace.css");
  assert.match(workspace, /\[data-workspace=nearby\]\s*\.map-wrap\s*\{\s*overflow:\s*visible\s*\}/);
});
