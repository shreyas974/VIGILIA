// Which backend each host uses (web/src/firebase-config.js): production hosts always reach the real
// project and never the emulators; App Check runs only on production hosts, and only with a key.
import { test } from "node:test";
import assert from "node:assert/strict";

import { APP_CHECK_SITE_KEY, DEMO_PROJECT, LIVE_PROJECT, appCheckEnabled, backend, usesEmulators } from "../src/firebase-config.js";

test("hosts map to their backend", () => {
  assert.equal(backend("127.0.0.1"), "emulator");
  assert.equal(backend("[::1]"), "emulator");
  assert.equal(backend("localhost"), "live-local");
  for (const host of ["vigilia-skit.vercel.app", "vigilia-skit-2026.web.app", "vigilia-skit-2026.firebaseapp.com"]) assert.equal(backend(host), "live", host);
  assert.equal(backend("example.org"), "hosted");
});

test("the emulators are used only at 127.0.0.1 and only for a demo- project", () => {
  assert.equal(usesEmulators("emulator", DEMO_PROJECT), true);
  assert.equal(usesEmulators("emulator", LIVE_PROJECT), false);
  for (const mode of ["live", "live-local", "hosted"]) {
    assert.equal(usesEmulators(mode, DEMO_PROJECT), false, mode);
    assert.equal(usesEmulators(mode, LIVE_PROJECT), false, mode);
  }
  for (const host of ["vigilia-skit.vercel.app", "vigilia-skit-2026.web.app", "localhost"]) {
    assert.equal(usesEmulators(backend(host), DEMO_PROJECT), false, host);
  }
});

test("App Check runs on production hosts with a site key only", () => {
  assert.equal(appCheckEnabled("live", "6Lc-example"), true);
  for (const mode of ["emulator", "live-local", "hosted"]) assert.equal(appCheckEnabled(mode, "6Lc-example"), false, mode);
  assert.equal(appCheckEnabled("live", ""), false);
  assert.equal(appCheckEnabled("live"), APP_CHECK_SITE_KEY.length > 0);
});
