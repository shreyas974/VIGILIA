// The companion: its moods, its corner, where it is and where it must not be.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { KN } from "../src/i18n-kn.js";
import {
  ANNOUNCE_COOLDOWN_MS, DOCK_STORAGE_KEY, GLAD_MS, IDLE_SLEEP_MS, SAYS, createCompanionState, loadDockPrefs, poseOf, reduceCompanionState, saveDockPrefs, shouldAnnounce, snapCorner,
} from "../src/ui/pet-moods.js";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(web, p), "utf8");

test("snapCorner picks the nearest screen corner across desktop and mobile sizes", () => {
  assert.equal(snapCorner(1200, 800, 1440, 900), "bottom-right");
  assert.equal(snapCorner(100, 800, 1440, 900), "bottom-left");
  assert.equal(snapCorner(1300, 120, 1440, 900), "top-right");
  assert.equal(snapCorner(80, 90, 1440, 900), "top-left");
  assert.equal(snapCorner(300, 700, 390, 844), "bottom-right");
});

test("dock preferences persist corner and collapsed state under vigiliaDock safely", () => {
  const map = new Map();
  const storage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, v),
  };
  assert.deepEqual(loadDockPrefs(storage), { corner: "bottom-right", collapsed: false });
  saveDockPrefs(storage, { corner: "top-left", collapsed: true });
  assert.ok(map.has(DOCK_STORAGE_KEY));
  assert.deepEqual(loadDockPrefs(storage), { corner: "top-left", collapsed: true });

  // Corrupted or invalid storage values fall back cleanly.
  map.set(DOCK_STORAGE_KEY, "{broken json");
  assert.deepEqual(loadDockPrefs(storage), { corner: "bottom-right", collapsed: false });
  map.set(DOCK_STORAGE_KEY, JSON.stringify({ corner: "middle", collapsed: 1 }));
  assert.deepEqual(loadDockPrefs(storage), { corner: "bottom-right", collapsed: true });
});

test("what the assistant does comes first; otherwise the pet is glad for a moment, sleeps and wakes", () => {
  let state = createCompanionState(1000), says = null;
  const now = (event, at) => ({ state, says } = reduceCompanionState(state, event, at));
  assert.equal(poseOf(state), "idle");

  // Pressed: glad, for a moment
  now({ type: "greet" }, 2000);
  assert.deepEqual([poseOf(state), says], ["happy", "happy"]);
  now({ type: "tick" }, 2000 + GLAD_MS);
  assert.equal(poseOf(state), "idle");
  now({ type: "greet", quiet: true }, 3900);
  assert.equal(says, null, "a finished task is not read out twice");
  now({ type: "tick" }, 3900 + GLAD_MS);

  // Stroked to and fro three times: glad
  [100, 120, 95, 125, 90].forEach((x, i) => now({ type: "stroke", x }, 6000 + i * 100));
  assert.deepEqual([poseOf(state), says], ["happy", "happy"]);
  now({ type: "tick" }, 6400 + GLAD_MS);

  // Nothing happens: it sleeps, and wakes at the first sign of somebody
  now({ type: "tick" }, 6400 + IDLE_SLEEP_MS - 10);
  assert.equal(poseOf(state), "idle");
  now({ type: "tick" }, 6400 + IDLE_SLEEP_MS);
  assert.deepEqual([poseOf(state), says], ["resting", "resting"]);
  now({ type: "activity" }, 60_000);
  assert.deepEqual([poseOf(state), says], ["idle", "wake"]);

  // It shows listening, thinking and speaking only when the assistant does exactly that, also over a mood
  now({ type: "greet" }, 61_000);
  for (const doing of ["listening", "thinking", "speaking"]) {
    now({ type: "talk", state: doing }, 61_100);
    assert.deepEqual([poseOf(state), says], [doing, doing]);
  }
  for (const quiet of ["ready", "off", "waiting", "needs", undefined]) {
    now({ type: "talk", state: "speaking" }, 70_000);
    now({ type: "talk", state: quiet }, 70_000);
    now({ type: "tick" }, 70_000);
    assert.equal(poseOf(state), "idle", `it must not pretend anything while "${quiet}"`);
  }
  now({ type: "talk", state: "thinking" }, 71_000);
  now({ type: "tick" }, 71_000 + IDLE_SLEEP_MS * 2);
  assert.equal(poseOf(state), "thinking", "it never sleeps while the assistant works");
});

test("shouldAnnounce throttles aria-live updates to at most once every 5s", () => {
  assert.equal(shouldAnnounce("", 0, "Companion is listening.", 1000), true);
  assert.equal(shouldAnnounce("Companion is listening.", 1000, "Companion is speaking.", 3000), false, "within 5s cooldown");
  assert.equal(shouldAnnounce("Companion is listening.", 1000, "Companion is speaking.", 1000 + ANNOUNCE_COOLDOWN_MS), true, "after 5s cooldown");
  assert.equal(shouldAnnounce("Companion is asleep.", 1000, "Companion is asleep.", 1000 + ANNOUNCE_COOLDOWN_MS), false, "avoids immediate duplicate repeat");
});

test("the companion adheres to strict CSP (no inline style attributes or style tags)", () => {
  for (const file of ["src/ui/dock.js", "src/ui/pet-moods.js", "src/ui/pets.js", "src/ui/stage.js", "src/ui/pet-life.js", "src/ui/guide.js", "src/ui/flipbook.js"]) {
    const code = read(file).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    assert.doesNotMatch(code, /setAttribute\(\s*["']style["']/, `${file}: never uses setAttribute("style")`);
    assert.doesNotMatch(code, /<style\b/i, `${file}: never injects inline style element`);
    assert.doesNotMatch(code, /\sstyle="/i, `${file}: never injects inline style attribute`);
  }
});

test("what the companion says to a screen reader has Kannada", () => {
  for (const text of Object.values(SAYS)) assert.match(KN[text] ?? "", /[ಀ-೿]/, text);
});

test("the pet is not where somebody may need help quickly, and never the only way to anything", () => {
  const shell = read("src/ui/shell.js"), panel = read("src/assistant/panel.js");
  assert.match(shell, /NO_PET = new Set\(\["journey", "help"\]\)/);
  assert.match(shell, /if \(NO_PET\.has\(page\)\) \{[\s\S]*?ask-open[\s\S]*?\} else if \(!HAS_STAGE\.has\(page\) && !HAS_PEEK\.has\(page\)\) open = mountDock/);
  assert.match(shell, /const HAS_PEEK = new Set\(\["setup", "invite"\]\)/, "there it looks over the card instead");
  assert.match(shell, /if \(!NO_PET\.has\(page\)\) petInMenu/, "the menu shows the pet there");
  assert.match(shell, /id="top-help"/, "help is a button of its own");
  assert.doesNotMatch(["dock", "pet-moods", "stage", "pet-life", "flipbook", "pet-lines"].map((name) => read(`src/ui/${name}.js`)).join(""), /tel:|112|requestHelp|getUserMedia/, "the pet calls nobody and opens no microphone");
  assert.match(panel, /vigilia:assistant-state/);
  assert.doesNotMatch(panel, /petPicture|pets\.js/, "the conversation works without the pet");
});
