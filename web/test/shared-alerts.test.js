// Positions left behind by a closed page are removed by the next one (src/session/shared-alerts.js).

import { test } from "node:test";
import assert from "node:assert/strict";

import { SharedAlerts } from "../src/session/shared-alerts.js";

function browser({ sharingElsewhere = false } = {}) {
  const kept = new Map();
  const storage = {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => kept.set(key, value),
    removeItem: (key) => kept.delete(key),
  };
  const requested = [];
  const locks = {
    request(name, options, run) {
      requested.push(options);
      return Promise.resolve(run(options.ifAvailable && sharingElsewhere ? null : {}));
    },
  };
  return { kept, storage, locks, requested };
}
const ids = (kept) => JSON.parse([...kept.values()][0] ?? "[]").map((entry) => entry.alertId);

test("a request is remembered while its position may be out there, and forgotten once it is gone", () => {
  const at = browser();
  const alerts = new SharedAlerts(at);
  alerts.remember("me", "a1");
  alerts.remember("me", "a1");
  alerts.remember("me", "a2");
  assert.deepEqual(ids(at.kept), ["a1", "a2"]);
  assert.doesNotMatch([...at.kept.values()][0], /lat|lon|\d\.\d/); // never a position
  assert.deepEqual(at.requested, [{ mode: "shared" }]); // held once, until the page closes
  alerts.forget("a1");
  alerts.forget("a2");
  assert.equal(at.kept.size, 0);
});

test("the next page removes what was left behind, for the person signed in only", async () => {
  const at = browser();
  const before = new SharedAlerts(at);
  before.remember("me", "a1");
  before.remember("someone-else", "b1");
  before.remember("me", "a2");
  const stopped = [];
  await new SharedAlerts(at).clearLeftovers("me", async ({ alertId }) => stopped.push(alertId));
  assert.deepEqual(stopped, ["a1", "a2"]);
  assert.deepEqual(ids(at.kept), ["b1"]);
});

test("without a connection it stays for later; a request that no longer exists is forgotten", async () => {
  const at = browser();
  new SharedAlerts(at).remember("me", "a1");
  await assert.rejects(new SharedAlerts(at).clearLeftovers("me", async () => { throw new Error("No connection."); }));
  assert.deepEqual(ids(at.kept), ["a1"]);
  await new SharedAlerts(at).clearLeftovers("me", async () => { throw Object.assign(new Error("Gone."), { code: "not-found" }); });
  assert.equal(at.kept.size, 0);
});

test("another tab that is sharing keeps its position", async () => {
  const at = browser({ sharingElsewhere: true });
  new SharedAlerts(at).remember("me", "a1");
  await new SharedAlerts(at).clearLeftovers("me", async () => assert.fail("must not stop it"));
  assert.deepEqual(ids(at.kept), ["a1"]);
});

test("blocked storage never breaks sharing", async () => {
  const blocked = () => { throw new Error("blocked"); };
  const alerts = new SharedAlerts({ storage: { getItem: blocked, setItem: blocked, removeItem: blocked }, locks: undefined });
  alerts.remember("me", "a1");
  alerts.forget("a1");
  await alerts.clearLeftovers("me", async () => assert.fail("nothing is known"));
});
