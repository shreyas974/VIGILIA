// When the "No connection" message appears and goes (BannerClock in src/connection.js), on a fake clock.

import { test } from "node:test";
import assert from "node:assert/strict";

import { BannerClock } from "../src/connection.js";

function clock() {
  const shown = [];
  let timers = [];
  let now = 0;
  const banner = new BannerClock((what) => shown.push(what), {
    setTimer: (fn, ms) => {
      const id = { fn, at: now + ms };
      timers.push(id);
      return id;
    },
    clearTimer: (id) => (timers = timers.filter((t) => t !== id)),
  });
  const pass = (ms) => {
    now += ms;
    const due = timers.filter((t) => t.at <= now);
    timers = timers.filter((t) => t.at > now);
    for (const t of due) t.fn();
  };
  return { banner, shown, pass };
}

test("a normal start shows nothing", () => {
  const { banner, shown, pass } = clock();
  banner.change("unknown");
  pass(900);
  banner.change("online");
  pass(60_000);
  assert.deepEqual(shown, []);
});

test("a slow start says it is still connecting, then that it is back", () => {
  const { banner, shown, pass } = clock();
  banner.change("unknown");
  pass(4000);
  assert.deepEqual(shown, ["connecting"]);
  banner.change("online");
  pass(3000);
  assert.deepEqual(shown, ["connecting", "back", null]);
});

test("a lost connection is shown after a second, stays, and clears when it returns", () => {
  const { banner, shown, pass } = clock();
  banner.change("online");
  banner.change("offline");
  pass(999);
  assert.deepEqual(shown, []);
  pass(1);
  pass(600_000);
  assert.deepEqual(shown, ["offline"]);
  banner.change("unknown"); // a network again
  banner.change("online");
  pass(3000);
  assert.deepEqual(shown, ["offline", "connecting", "back", null]);
});

test("a blink is not worth a warning", () => {
  const { banner, shown, pass } = clock();
  banner.change("offline");
  pass(400);
  banner.change("online");
  pass(60_000);
  assert.deepEqual(shown, []);
});

test("lost again while saying it is back", () => {
  const { banner, shown, pass } = clock();
  banner.change("offline");
  pass(1000);
  banner.change("online");
  pass(1000);
  banner.change("offline");
  pass(5000);
  assert.deepEqual(shown, ["offline", "back", "offline"]);
});
