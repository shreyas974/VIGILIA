// Dictation on the page: a cancelled or replaced recording changes nothing; the names list is cut to size.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { STARTING_NAMES, Turns, namesFrom, savedNames } from "../src/assistant/dictate.js";

test("only the newest recording's text is shown, and nothing after a cancel", () => {
  const turns = new Turns();
  assert.equal(turns.accept("dictated", 4), false, "nothing was recorded");
  turns.begin();
  turns.cancel();
  assert.equal(turns.accept("dictated", 5), false, "a cancelled recording may not come back");
  turns.begin();
  assert.equal(turns.accept("dictated", 7), true);
  assert.equal(turns.accept("dictated", 8), false, "one text for one recording");
  assert.equal(turns.accept("cleaned", 6), false, "a tidy copy of an older text is dropped");
  assert.equal(turns.accept("cleaned", 7), true);
  turns.begin();
  assert.equal(turns.accept("cleaned", 7), false, "a new recording replaces the text on the screen");
});

test("the names list keeps names only, once each, at most 60", () => {
  assert.deepEqual(namesFrom("KR Puram\nkr puram, <b>Majestic</b>\n\nಯಲಹಂಕ"), ["KR Puram", "bMajesticb", "ಯಲಹಂಕ"]);
  assert.equal(namesFrom(Array.from({ length: 90 }, (_, i) => `Place ${i}`).join("\n")).length, 60);
  assert.deepEqual(savedNames({ getItem: () => null }), STARTING_NAMES);
  assert.deepEqual(savedNames({ getItem: () => "" }), [], "an emptied list stays empty");
});

test("dictated text is never sent: the panel only fills the text box", () => {
  const code = readFileSync(new URL("../src/assistant/dictate.js", import.meta.url), "utf8");
  assert.doesNotMatch(code, /companion\.(?:ask|press)\(|\.requestSubmit\(|\.submit\(|send\("text"|send\("plan"/);
  assert.match(code, /field\.value = draft\.value/);
});

test("the service gets the dictation flag at the release, and Escape cancels", () => {
  const core = readFileSync(new URL("../src/assistant/core.js", import.meta.url), "utf8"), panel = readFileSync(new URL("../src/assistant/panel.js", import.meta.url), "utf8");
  assert.match(core, /rest\(\{ dictate: this\.mode === "dictate" \}\)/);
  assert.match(panel, /event\.key === "Escape" && companion\.cancel\(\)/);
});
