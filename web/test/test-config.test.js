// The test run's Firebase config has its own ports, so it never meets a running app.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { EMULATORS, emulatorPorts } from "../src/firebase-config.js";
import { testConfig } from "../scripts/test-config.mjs";

const config = JSON.parse(readFileSync(new URL("../../firebase.json", import.meta.url), "utf8"));

test("the everyday and test ports share nothing", () => {
  const app = Object.values(EMULATORS[5050]);
  for (const port of Object.values(EMULATORS[5150])) assert.ok(!app.includes(port), port);
  assert.equal(emulatorPorts("5150").firestore, 8180);
  assert.equal(emulatorPorts("").auth, 9099);
  const client = readFileSync(new URL("../src/assistant/client.js", import.meta.url), "utf8");
  for (const page of [5050, 5150]) assert.ok(client.includes(`"http://127.0.0.1:${EMULATORS[page].voice}"`), `voice port for ${page}`);
});

test("the test config changes only the ports", () => {
  const made = testConfig(config);
  assert.equal(made.emulators.hosting.port, 5150);
  const csp = (c) => c.hosting.headers[0].headers.find((h) => h.key === "Content-Security-Policy").value;
  assert.equal(csp(made), csp(config).replaceAll(":9099", ":9199").replaceAll(":8080", ":8180").replaceAll(":5160", ":5260"));
  assert.deepEqual(made.firestore, config.firestore);
  assert.equal(config.emulators.hosting.port, 5050); // the original is untouched
});
