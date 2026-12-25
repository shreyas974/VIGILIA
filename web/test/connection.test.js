// Whether the backend can be reached (src/connection.js): the browser's word is a hint, the server's
// answer is proof, and an empty list read from memory is never "none".

import { test } from "node:test";
import assert from "node:assert/strict";

import { Connection, askAgain, heartbeat, isKnown, readWhenReachable, watchBrowser } from "../src/connection.js";

const settle = () => new Promise((r) => setImmediate(r));

function followed() {
  const connection = new Connection();
  const seen = [];
  connection.subscribe((state) => seen.push(state));
  return { connection, seen };
}

test("nothing is known until the server answers", () => {
  const { connection, seen } = followed();
  assert.equal(connection.state, "unknown");
  connection.browser(true); // proves nothing
  assert.equal(connection.state, "unknown");
  connection.server(true);
  assert.equal(connection.state, "online");
  assert.deepEqual(seen, ["online"]);
});

test("no network is offline at once; a network again is not yet the server", () => {
  const { connection, seen } = followed();
  connection.server(true);
  connection.browser(false);
  assert.equal(connection.state, "offline");
  connection.browser(true);
  assert.equal(connection.state, "unknown");
  connection.server(true);
  assert.deepEqual(seen, ["online", "offline", "unknown", "online"]);
});

test("an answer from the server wins over a browser that says it has no network", () => {
  const { connection } = followed();
  connection.browser(false);
  connection.server(true); // the demo on a laptop without Wi-Fi
  assert.equal(connection.state, "online");
});

test("listeners hear changes only, and can stop", () => {
  const connection = new Connection();
  let calls = 0;
  const stop = connection.subscribe(() => calls++);
  connection.server(false);
  connection.server(false);
  connection.browser(false);
  assert.equal(calls, 1);
  stop();
  connection.server(true);
  assert.equal(calls, 1);
});

test("nextOnline waits for the next answer, even when the state is online now", async () => {
  const connection = new Connection();
  connection.server(true);
  let reached = false;
  const next = connection.nextOnline().then(() => (reached = true));
  await settle();
  assert.equal(reached, false);
  connection.server(false);
  connection.browser(true);
  await settle();
  assert.equal(reached, false);
  connection.server(true);
  await next;
  assert.equal(reached, true);
});

test("the browser's events are followed, and its first word when it has no network", () => {
  const target = new EventTarget();
  target.navigator = { onLine: false };
  const connection = new Connection();
  watchBrowser(target, connection);
  assert.equal(connection.state, "offline");
  target.dispatchEvent(new Event("online"));
  assert.equal(connection.state, "unknown");
  target.dispatchEvent(new Event("offline"));
  assert.equal(connection.state, "offline");
});

test("what a snapshot says about the connection", () => {
  const cached = { fromCache: true, hasPendingWrites: false };
  const fresh = { fromCache: false, hasPendingWrites: false };
  assert.equal(heartbeat(fresh, true, false), true);
  assert.equal(heartbeat({ fromCache: false, hasPendingWrites: true }, false, true), null); // our own write, not an answer
  assert.equal(heartbeat(cached, true, false), false); // Firestore gave up on the first load
  assert.equal(heartbeat(cached, false, false), null); // documents from memory while still loading
  assert.equal(heartbeat(cached, false, true), false); // was in step, now is not
});

test("an empty list from memory is not known to be empty", () => {
  assert.equal(isKnown({ fromCache: true }, true), false);
  assert.equal(isKnown({ fromCache: true }, false), true);
  assert.equal(isKnown({ fromCache: false }, true), true);
});

test("while offline it asks again, waiting longer each time, and stops once something answers", async () => {
  const connection = new Connection();
  const waits = [];
  let asked = 0;
  askAgain(async () => {
    asked++;
    if (asked < 5) throw new Error("still nothing");
    connection.server(true);
  }, connection, { wait: async (ms) => void waits.push(ms) });
  connection.server(false);
  for (let i = 0; i < 20; i++) await settle();
  assert.equal(asked, 5);
  assert.deepEqual(waits, [5000, 10_000, 20_000, 30_000, 30_000]);
  connection.server(false); // lost again: starts over
  for (let i = 0; i < 20; i++) await settle();
  assert.equal(asked, 6);
});

test("a read that fails says so once and is made again each time the server is reached", async () => {
  const connection = new Connection();
  let reads = 0;
  const failures = [];
  const answer = readWhenReachable(async () => {
    reads++;
    if (reads < 3) {
      connection.server(false);
      throw new Error(`no answer ${reads}`);
    }
    return "the list";
  }, (error) => failures.push(error.message), connection);
  await settle();
  assert.deepEqual([reads, failures], [1, ["no answer 1"]]);
  connection.server(true);
  await settle();
  assert.equal(reads, 2); // it failed again: no second message, and no tight loop
  connection.server(true);
  assert.equal(await answer, "the list");
  assert.deepEqual([reads, failures], [3, ["no answer 1"]]);
});
