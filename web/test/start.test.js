// `npm start` (web/scripts/start.mjs): what it says when something is missing on the computer.

import { test } from "node:test";
import assert from "node:assert/strict";

import { REQUEST_LOG, majorVersion, missing, missingForVoice } from "../scripts/start.mjs";

test("versions are read from what each program prints", () => {
  assert.equal(majorVersion("v26.13.0"), 26);
  assert.equal(majorVersion('openjdk version "25.0.5.1" 2026-11-17 LTS\nOpenJDK Runtime Environment'), 25);
  assert.equal(majorVersion('java version "1.8.0_401"'), 1);
  assert.equal(majorVersion("16.0.1\n"), 16);
  assert.equal(majorVersion(""), 0);
});

test("a ready computer has nothing missing; otherwise each line names one thing and how to get it", () => {
  const ready = { node: "v24.12.0", java: 'openjdk version "25.0.1"', firebase: "16.0.1" };
  assert.deepEqual(missing(ready), []);
  assert.deepEqual(missing({ ...ready, java: 'openjdk version "21.0.4"', firebase: "15.2.0" }), []);
  assert.match(missing({ ...ready, node: "v20.11.0" })[0], /Node\.js 24.*nodejs\.org/);
  assert.match(missing({ ...ready, java: 'openjdk version "21.0.4"' })[0], /Java 25.*older/);
  assert.match(missing({ ...ready, java: "" })[0], /Java 25/);
  assert.match(missing({ ...ready, firebase: "" })[0], /npm install -g firebase-tools/);
  assert.equal(missing({ node: "v18.0.0", java: "", firebase: "" }).length, 3);
});

test("the voice conversation names what it still needs", () => {
  const ready = { python: true, filters: " .. flite             |->A       Synthesize voice from text using libflite.\n", models: "NAME          ID              SIZE\nqwen2.5:3b    357c53fb659c    1.9 GB\n" };
  assert.deepEqual(missingForVoice(ready), []);
  assert.match(missingForVoice({ ...ready, python: false })[0], /\.venv-voice/);
  assert.match(missingForVoice({ ...ready, filters: " .. volume  A->A  Change input volume.\n" })[0], /flite/);
  assert.match(missingForVoice({ ...ready, models: "" })[0], /Ollama, running/);
  assert.match(missingForVoice({ ...ready, models: "NAME ID SIZE\nqwen2.5:3b-instruct 1 2\n" })[0], /ollama pull qwen2\.5:3b/);
});

test("only the request log is hidden, never a warning or a verification link", () => {
  assert.match('i  hosting: 127.0.0.1 - - [25/Dec/2026:12:31:30 +0000] "GET /offline HTTP/1.1" 200 1736 "-" "curl/8.23.0"', REQUEST_LOG);
  for (const line of [
    "+  hosting[demo-vigilia]: Local server: http://127.0.0.1:5050",
    "!  hosting: Port 5050 is not open on 127.0.0.1, could not start Hosting Emulator.",
    "To verify the email address a@example.test, follow this link: http://127.0.0.1:9099/emulator/action?mode=verifyEmail&oobCode=x",
  ]) assert.doesNotMatch(line, REQUEST_LOG);
});
