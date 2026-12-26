// Pure state, geometry, persistence and accessibility tests for the floating companion dock.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  ANNOUNCE_COOLDOWN_MS,
  DOCK_STORAGE_KEY,
  IDLE_SLEEP_MS,
  IDLE_YAWN_MS,
  clampEyeOffset,
  computeHeadTilt,
  createCompanionState,
  isNightHour,
  loadDockPrefs,
  reduceCompanionState,
  saveDockPrefs,
  shouldAnnounce,
  snapCorner,
  visualMood,
} from "../src/ui/companion-dock.js";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(web, p), "utf8");

test("snapCorner picks the nearest screen corner across desktop and mobile sizes", () => {
  assert.equal(snapCorner(1200, 800, 1440, 900), "bottom-right");
  assert.equal(snapCorner(100, 800, 1440, 900), "bottom-left");
  assert.equal(snapCorner(1300, 120, 1440, 900), "top-right");
  assert.equal(snapCorner(80, 90, 1440, 900), "top-left");
  assert.equal(snapCorner(300, 700, 390, 844), "bottom-right");
});

test("clampEyeOffset keeps gaze inside eye bounds and computeHeadTilt decays beyond 300px", () => {
  const far = clampEyeOffset(5000, -4000, 3.2);
  assert.ok(Math.hypot(far.x, far.y) <= 3.21, "clamped to maxRadius");
  assert.ok(far.x > 0 && far.y < 0, "keeps gaze direction");

  const near = clampEyeOffset(0, 0, 3.2);
  assert.deepEqual(near, { x: 0, y: 0 });

  assert.equal(computeHeadTilt(400, 0, 300, 9), 0, "outside 300px does not tilt");
  assert.ok(computeHeadTilt(120, 20, 300, 9) > 0, "right pointer tilts right");
  assert.ok(computeHeadTilt(-120, 20, 300, 9) < 0, "left pointer tilts left");
});

test("isNightHour enables lantern between 19:00 and 06:00 only", () => {
  for (const h of [19, 20, 23, 0, 3, 5]) assert.equal(isNightHour(h), true, `hour ${h} is night`);
  for (const h of [6, 9, 12, 18]) assert.equal(isNightHour(h), false, `hour ${h} is day`);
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

test("reduceCompanionState handles idle yawn/sleep, wake, clicks/dizzy, petting, toasts, guide and walk calm", () => {
  let state = createCompanionState(1000, { hour: 14 });
  assert.equal(visualMood(state), "idle");

  // Hover perks ears, unhover returns to idle
  ({ state } = reduceCompanionState(state, { type: "hover", active: true }, 1100));
  assert.equal(visualMood(state), "curious");
  ({ state } = reduceCompanionState(state, { type: "hover", active: false }, 1200));
  assert.equal(visualMood(state), "idle");

  // Typing triggers brief bob, expires on tick
  ({ state } = reduceCompanionState(state, { type: "typing" }, 1300));
  assert.equal(visualMood(state), "typing");
  ({ state } = reduceCompanionState(state, { type: "tick" }, 1700));
  assert.equal(visualMood(state), "idle");

  // Single click hops; 4 rapid clicks trigger dizzy for 1s
  ({ state } = reduceCompanionState(state, { type: "click" }, 2000));
  assert.equal(visualMood(state), "hop");
  ({ state } = reduceCompanionState(state, { type: "click" }, 2200));
  ({ state } = reduceCompanionState(state, { type: "click" }, 2400));
  ({ state } = reduceCompanionState(state, { type: "click" }, 2600));
  assert.equal(visualMood(state), "dizzy");
  ({ state } = reduceCompanionState(state, { type: "tick" }, 3700));
  assert.equal(visualMood(state), "idle");

  // Petting: 3 back-and-forth sweeps trigger petted + polite announcement
  let announceKey = null;
  ({ state } = reduceCompanionState(state, { type: "pet_sweep", x: 100 }, 4000));
  ({ state } = reduceCompanionState(state, { type: "pet_sweep", x: 120 }, 4100));
  ({ state } = reduceCompanionState(state, { type: "pet_sweep", x: 95 }, 4200));
  ({ state } = reduceCompanionState(state, { type: "pet_sweep", x: 125 }, 4300));
  ({ state, announceKey } = reduceCompanionState(state, { type: "pet_sweep", x: 90 }, 4400));
  assert.equal(visualMood(state), "petted");
  assert.equal(announceKey, "dock.announce.petted");
  ({ state } = reduceCompanionState(state, { type: "tick" }, 5100));
  assert.equal(visualMood(state), "idle");

  // Toast success celebrates; toast error shows worried + announcement
  ({ state } = reduceCompanionState(state, { type: "toast", kind: "success" }, 5200));
  assert.equal(visualMood(state), "celebrate");
  ({ state, announceKey } = reduceCompanionState(state, { type: "toast", kind: "error" }, 5900));
  assert.equal(visualMood(state), "worried");
  assert.equal(announceKey, "dock.announce.worried");
  ({ state } = reduceCompanionState(state, { type: "tick" }, 6600));
  assert.equal(visualMood(state), "idle");

  // Idle yawn at 20s and sleep at 45s; activity wakes with stretch
  ({ state } = reduceCompanionState(state, { type: "tick" }, 5900 + IDLE_YAWN_MS + 10));
  assert.equal(visualMood(state), "yawn");
  ({ state, announceKey } = reduceCompanionState(state, { type: "tick" }, 5900 + IDLE_SLEEP_MS + 10));
  assert.equal(visualMood(state), "sleep");
  assert.equal(announceKey, "dock.announce.sleep");
  ({ state, announceKey } = reduceCompanionState(state, { type: "activity" }, 5900 + IDLE_SLEEP_MS + 500));
  assert.equal(visualMood(state), "wake");
  assert.equal(announceKey, "dock.announce.wake");

  // Guide states take visual priority over idle moods
  ({ state, announceKey } = reduceCompanionState(state, { type: "guide", detail: { phase: "listening" } }, 60_000));
  assert.equal(visualMood(state), "listening");
  assert.equal(announceKey, "dock.announce.listening");
  ({ state } = reduceCompanionState(state, { type: "guide", detail: { phase: "choose", speaking: true } }, 61_000));
  assert.equal(visualMood(state), "speaking");
  ({ state } = reduceCompanionState(state, { type: "guide", detail: { phase: "choose", speaking: false, thinking: true } }, 62_000));
  assert.equal(visualMood(state), "thinking");
  ({ state } = reduceCompanionState(state, { type: "guide", detail: { phase: "choose" } }, 63_000));

  // Active walk forces calm state and suppresses playful hops
  ({ state } = reduceCompanionState(state, { type: "walk", active: true }, 64_000));
  assert.equal(visualMood(state), "calm");
  ({ state } = reduceCompanionState(state, { type: "click" }, 64_500));
  assert.equal(visualMood(state), "calm");
});

test("shouldAnnounce throttles aria-live updates to at most once every 5s", () => {
  assert.equal(shouldAnnounce("", 0, "Companion is listening.", 1000), true);
  assert.equal(shouldAnnounce("Companion is listening.", 1000, "Companion is speaking.", 3000), false, "within 5s cooldown");
  assert.equal(shouldAnnounce("Companion is listening.", 1000, "Companion is speaking.", 1000 + ANNOUNCE_COOLDOWN_MS), true, "after 5s cooldown");
  assert.equal(shouldAnnounce("Companion is asleep.", 1000, "Companion is asleep.", 1000 + ANNOUNCE_COOLDOWN_MS), false, "avoids immediate duplicate repeat");
});

test("no script writes a style attribute or a style tag: the content security policy would refuse it", () => {
  const files = ["ui", "pages", "guide", "companion", "environment", "three"].flatMap((folder) => readdirSync(join(web, "src", folder)).filter((name) => name.endsWith(".js")).map((name) => `src/${folder}/${name}`));
  assert.ok(files.length > 60);
  for (const file of files) {
    const code = read(file).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    assert.doesNotMatch(code, /setAttribute\(\s*["']style["']/, `${file}: never uses setAttribute("style")`);
    assert.doesNotMatch(code, /<style\b/i, `${file}: never injects inline style element`);
    assert.doesNotMatch(code, /\sstyle="/i, `${file}: never injects inline style attribute`);
  }
});
