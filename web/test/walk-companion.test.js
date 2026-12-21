import test from "node:test";
import assert from "node:assert/strict";
import { makeCheckIn } from "../src/session/walk-companion.js";

test("no reminder without an explicit allowed selection", () => {
  const clock = makeCheckIn({ now: () => 1000 });
  for (const choice of [undefined, "5", 0, -1, 1, 15, NaN, Infinity]) {
    assert.deepEqual(clock.start(choice), { phase: "off", minutes: 0 });
  }
});

test("foreground can notice an elapsed reminder, including on return from a hidden page", () => {
  let now = 42;
  const clock = makeCheckIn({ now: () => now });
  assert.deepEqual(clock.start(5), { phase: "waiting", minutes: 5 });
  now += 299999;
  assert.equal(clock.state().phase, "waiting");
  now++;
  assert.equal(clock.state().phase, "due");
  now += 60_000;
  assert.equal(clock.state().phase, "due");
});

test("an explicit reply rearms from now; cancel resets it completely", () => {
  let now = 42;
  const clock = makeCheckIn({ now: () => now });
  clock.start(10);
  now += 700000;
  assert.equal(clock.state().phase, "due");
  assert.deepEqual(clock.repeat(), { phase: "waiting", minutes: 10 });
  now += 600000;
  assert.equal(clock.state().phase, "due");
  assert.deepEqual(clock.clear(), { phase: "off", minutes: 0 });
  assert.equal(clock.repeat().phase, "off");
});
