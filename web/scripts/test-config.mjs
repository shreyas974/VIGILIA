// Writes firebase.test.json: firebase.json with the test ports (5150, 9199, 8180 and the rest from
// EMULATORS in src/firebase-config.js), so a test run never meets a running app (npm start). The
// security header changes only its emulator ports. Run by tests/test_firebase.py; not committed.
//
//   node web/scripts/test-config.mjs

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { EMULATORS } from "../src/firebase-config.js";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const app = EMULATORS[5050];
const test = EMULATORS[5150];

/** The test config from the everyday one; throws when firebase.json no longer has the ports it expects. */
export function testConfig(config) {
  const copy = structuredClone(config);
  const e = copy.emulators;
  if (e.auth.port !== app.auth || e.firestore.port !== app.firestore || e.hosting.port !== app.hosting) {
    throw new Error("firebase.json emulator ports changed: update EMULATORS in web/src/firebase-config.js");
  }
  e.auth.port = test.auth;
  e.firestore.port = test.firestore;
  e.firestore.websocketPort = test.websocket;
  e.hosting.port = test.hosting;
  e.hub = { host: "127.0.0.1", port: test.hub };
  e.logging = { host: "127.0.0.1", port: test.logging };
  let changed = 0;
  for (const rule of copy.hosting.headers) {
    for (const header of rule.headers) {
      if (header.key !== "Content-Security-Policy") continue;
      const to = { [app.auth]: test.auth, [app.firestore]: test.firestore, [app.voice]: test.voice };
      header.value = header.value.replace(/(https?|wss?):\/\/127\.0\.0\.1:(9099|8080|5160)\b/g, (_, scheme, port) => {
        changed += 1;
        return `${scheme}://127.0.0.1:${to[port]}`;
      });
    }
  }
  if (!changed) throw new Error("no emulator ports found in the security header");
  return copy;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const config = JSON.parse(readFileSync(join(repo, "firebase.json"), "utf8"));
  writeFileSync(join(repo, "firebase.test.json"), `${JSON.stringify(testConfig(config), null, 2)}\n`);
  console.log("firebase.test.json: pages 5150, sign-in 9199, database 8180");
}
