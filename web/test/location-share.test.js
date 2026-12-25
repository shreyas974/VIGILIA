// Sharing the location after the person asks for help: only after they press Share, only with the
// help request that reached someone, pinned to that request while it is shared, and never after
// they stop, decline or end the session.

import { test } from "node:test";
import assert from "node:assert/strict";

import { LocationSharing } from "../src/session/location-share.js";

const settle = () => new Promise((r) => setImmediate(r));
const fix = (lat = 12.97, lon = 77.59) => ({ lat, lon, accuracy: 12.4 });
const sent = (alertId, deliveredTo = 2) => ({ status: deliveredTo ? "all" : "none", outcome: { alertId, recipients: 2, deliveredTo } });

/** A help request write the test finishes itself. */
function ticket() {
  let resolve, reject;
  const promise = new Promise((res, rej) => ([resolve, reject] = [res, rej]));
  return { promise, resolve, reject };
}

/** Fake shareLocation / stopSharingLocation calls, and a clock. */
function backend({ hold = false } = {}) {
  const shares = [];
  const stops = [];
  const releases = [];
  let clock = 1_000_000;
  const sharing = new LocationSharing({
    share: (payload) => {
      shares.push(payload);
      return hold ? new Promise((r) => releases.push(() => r({ shared: 2 }))) : Promise.resolve({ shared: 2 });
    },
    stop: (payload) => {
      stops.push(payload);
      return Promise.resolve();
    },
    now: () => clock,
  });
  return { sharing, shares, stops, releases, advance: (ms) => (clock += ms) };
}

test("Share pressed while the help request is still being sent waits for it, then shares with its alert", async () => {
  const { sharing, shares } = backend();
  const help = ticket();
  const result = sharing.approve(help.promise, fix());
  await settle();
  assert.equal(shares.length, 0); // nothing before the help request's outcome is known
  help.resolve(sent("a1"));
  assert.equal((await result).status, "shared");
  assert.equal(shares.length, 1);
  assert.equal(shares[0].alertId, "a1");
  assert.deepEqual(Object.keys(shares[0]).sort(), ["accuracy", "alertId", "lat", "lon", "trail"]);
  assert.equal(sharing.alertId, "a1");
});

for (const [how, cancel] of [
  ["stopped", (s) => s.revoke()],
  ["declined", (s) => s.decline()],
  ["the session ended", (s) => s.end()],
]) {
  test(`no location is sent when sharing was ${how} while the help request was pending`, async () => {
    const { sharing, shares } = backend();
    const help = ticket();
    const result = sharing.approve(help.promise, fix());
    await cancel(sharing);
    help.resolve(sent("a1"));
    assert.equal((await result).status, "cancelled");
    sharing.update(fix(12.98, 77.6));
    assert.equal(shares.length, 0);
    assert.equal(sharing.alertId, null);
  });
}

test("an ended session never shares again, even when Share is pressed afterwards", async () => {
  const { sharing, shares } = backend();
  await sharing.end();
  assert.equal((await sharing.approve(Promise.resolve(sent("a1")), fix())).status, "cancelled");
  assert.equal(shares.length, 0);
});

test("no location when the help request reached nobody, failed, or there was none", async () => {
  const { sharing, shares } = backend();
  assert.equal((await sharing.approve(Promise.resolve(sent("a1", 0)), fix())).status, "nobody");
  assert.equal((await sharing.approve(Promise.reject(new Error("offline")), fix())).status, "nobody");
  assert.equal((await sharing.approve(null, fix())).status, "nobody");
  assert.equal((await sharing.approve(Promise.resolve({ status: "no-contacts", outcome: null }), fix())).status, "nobody");
  sharing.update(fix(12.98, 77.6));
  assert.equal(shares.length, 0);
});

test("a newer Share press replaces a pending one: only the newest approval can send", async () => {
  const { sharing, shares } = backend();
  const older = ticket();
  const first = sharing.approve(older.promise, fix());
  const second = sharing.approve(Promise.resolve(sent("a2")), fix());
  assert.equal((await second).status, "shared");
  older.resolve(sent("a1"));
  assert.equal((await first).status, "cancelled");
  assert.deepEqual(shares.map((s) => s.alertId), ["a2"]);
});

test("while shared, the location stays pinned to the approved alert after a later help request", async () => {
  const { sharing, shares, advance } = backend();
  await sharing.approve(Promise.resolve(sent("a1")), fix());
  // A later SOS delivered a2; neither the periodic update nor a new Share press moves the location.
  advance(61_000);
  await sharing.update(fix(12.98, 77.6));
  await sharing.approve(Promise.resolve(sent("a2")), fix(12.99, 77.61));
  assert.deepEqual(shares.map((s) => s.alertId), ["a1", "a1", "a1"]);
  assert.equal(sharing.alertId, "a1");
});

test("stopping revokes the alert that was approved for sharing", async () => {
  const { sharing, stops } = backend();
  assert.equal(await sharing.revoke(), false); // nothing shared, nothing to clear
  assert.equal(stops.length, 0);
  await sharing.approve(Promise.resolve(sent("a1")), fix());
  assert.equal(await sharing.revoke(), true);
  assert.deepEqual(stops, [{ alertId: "a1" }]);
  assert.equal(sharing.alertId, null);
});

test("declining while shared stops sharing", async () => {
  const { sharing, stops, shares, advance } = backend();
  await sharing.approve(Promise.resolve(sent("a1")), fix());
  await sharing.decline();
  assert.deepEqual(stops, [{ alertId: "a1" }]);
  advance(61_000);
  sharing.update(fix(12.98, 77.6));
  assert.equal(shares.length, 1);
});

test("a location write still in flight when sharing stops is cleared again once it lands", async () => {
  const { sharing, shares, stops, releases } = backend({ hold: true });
  const result = sharing.approve(Promise.resolve(sent("a1")), fix());
  await settle();
  assert.equal(shares.length, 1);
  await sharing.revoke();
  assert.deepEqual(stops, [{ alertId: "a1" }]);
  releases[0]();
  await result;
  await settle();
  assert.deepEqual(stops, [{ alertId: "a1" }, { alertId: "a1" }]);
});

test("approved before a position is known: the first usable position is shared, none after stopping", async () => {
  const { sharing, shares } = backend();
  assert.equal((await sharing.approve(Promise.resolve(sent("a1")), null)).status, "waiting");
  assert.equal(shares.length, 0);
  await sharing.update(fix());
  assert.equal(shares.length, 1);
  await sharing.revoke();
  sharing.update(fix(12.98, 77.6));
  assert.equal(shares.length, 1);
});

test("while shared, a new position is sent about once a minute and only after moving 20 m", async () => {
  const { sharing, shares, advance } = backend();
  await sharing.approve(Promise.resolve(sent("a1")), fix());
  advance(61_000);
  sharing.update(fix()); // not moved
  advance(1_000);
  await sharing.update(fix(12.9705, 77.59)); // ~55 m, a minute on
  advance(30_000);
  sharing.update(fix(12.972, 77.59)); // moved, but too soon
  assert.equal(shares.length, 2);
  assert.equal(shares[1].trail.length, 2);
  assert.deepEqual(Object.keys(shares[1].trail[0]).sort(), ["accuracy", "at", "lat", "lon"]);
});

/** A backend whose calls fail while `lost` is true. */
function unreliable() {
  const link = { lost: false, shares: [], stops: [], clock: 1_000_000 };
  const answer = (list, result) => (payload) => {
    if (link.lost) return Promise.reject(new Error("No connection."));
    list.push(payload);
    return Promise.resolve(result);
  };
  link.sharing = new LocationSharing({ share: answer(link.shares, { shared: 1 }), stop: answer(link.stops, { cleared: 1 }), now: () => link.clock });
  return link;
}

test("stopping without a connection keeps the alert, and clears it once the connection is back", async () => {
  const link = unreliable();
  await link.sharing.approve(Promise.resolve(sent("a1")), fix());
  link.lost = true;
  await assert.rejects(link.sharing.revoke(), /No connection/);
  assert.equal(link.sharing.alertId, null); // nothing more is shared
  assert.deepEqual([...link.sharing.uncleared], ["a1"]);
  assert.equal(await link.sharing.retryClear(), false); // still no connection
  assert.deepEqual([...link.sharing.uncleared], ["a1"]);
  link.lost = false;
  assert.equal(await link.sharing.retryClear(), true);
  assert.deepEqual(link.stops, [{ alertId: "a1" }]);
  assert.equal(link.sharing.uncleared.size, 0);
  assert.equal(await link.sharing.retryClear(), false); // nothing left to do
  assert.equal(link.stops.length, 1);
});

test("ending the session without a connection leaves the same thing to clear", async () => {
  const link = unreliable();
  await link.sharing.approve(Promise.resolve(sent("a1")), fix());
  link.lost = true;
  await assert.rejects(link.sharing.end(), /No connection/);
  link.lost = false;
  assert.equal(await link.sharing.retryClear(), true);
  assert.deepEqual(link.stops, [{ alertId: "a1" }]);
});

test("sharing the same alert again means it is no longer waiting to be cleared", async () => {
  const link = unreliable();
  await link.sharing.approve(Promise.resolve(sent("a1")), fix());
  link.lost = true;
  await assert.rejects(link.sharing.revoke());
  link.lost = false;
  await link.sharing.approve(Promise.resolve(sent("a1")), fix());
  assert.equal(await link.sharing.retryClear(), false);
  assert.deepEqual(link.stops, []); // the position they share now stays
});

test("a position that could not be sent is tried again soon, without moving", async () => {
  const link = unreliable();
  link.lost = true;
  await assert.rejects(link.sharing.approve(Promise.resolve(sent("a1")), fix()), /No connection/);
  assert.equal(link.sharing.arrived, false);
  link.lost = false;
  link.clock += 9_000;
  assert.equal(link.sharing.update(fix()), null); // not at every tick
  link.clock += 1_000;
  await link.sharing.update(fix());
  assert.equal(link.shares.length, 1);
  assert.equal(link.sharing.arrived, true);
  link.clock += 120_000;
  assert.equal(link.sharing.update(fix()), null); // it arrived and they have not moved
});

test("once no contact can see the position any more, sharing ends and says so", async () => {
  const link = unreliable();
  const reached = { shared: 1 };
  link.sharing.share = (payload) => (link.shares.push(payload), Promise.resolve({ ...reached }));
  await link.sharing.approve(Promise.resolve(sent("a1")), fix());
  assert.equal(link.sharing.unseen, false);
  reached.shared = 0; // the last contact marked the request as seen
  link.clock += 61_000;
  await link.sharing.update(fix(12.98));
  assert.equal(link.sharing.unseen, true);
  assert.equal(link.sharing.alertId, null);
  link.clock += 61_000;
  assert.equal(link.sharing.update(fix(12.99)), null); // nothing more is sent
  assert.equal(link.shares.length, 2);
  assert.deepEqual(link.stops, []); // and there is nothing to clear
  assert.equal((await link.sharing.approve(Promise.resolve(sent("a1")), fix())).status, "unseen");
  reached.shared = 1;
  assert.equal((await link.sharing.approve(Promise.resolve(sent("a2")), fix())).status, "shared"); // a new help request
  assert.equal(link.sharing.unseen, false);
  assert.equal(link.sharing.alertId, "a2");
});
