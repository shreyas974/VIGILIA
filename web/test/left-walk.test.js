// A live session that ended because its page was left: the next page says so, once.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { rememberLeft, takeLeft } from "../src/session/left-walk.js";
import { KN } from "../src/i18n-kn.js";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const storage = () => {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
};

test("the next page hears about it once", () => {
  const tab = storage();
  assert.equal(takeLeft(tab), false);
  rememberLeft(tab);
  assert.equal(takeLeft(tab), true);
  assert.equal(takeLeft(tab), false);
});

test("blocked storage never stops a page", () => {
  const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() {} };
  for (const none of [blocked, null]) {
    assert.doesNotThrow(() => rememberLeft(none));
    assert.equal(takeLeft(none), false);
  }
});

test("a page shown again by Back is loaded afresh, and its connection was let go", () => {
  assert.match(read("src/ui/shell.js"), /addEventListener\("pageshow", \(\{ persisted \}\) => persisted && location\.reload\(\)\)/);
  const firebase = read("src/firebase.js");
  assert.match(firebase, /"pagehide", \(\{ persisted \}\) => persisted && disableNetwork\(db\)/);
  assert.match(firebase, /"pageshow", \(\{ persisted \}\) => persisted && enableNetwork\(db\)/);
});

test("the message is translated", () => {
  const [, message] = /const WALK_OVER = "([^"]+)"/.exec(read("src/ui/shell.js"));
  assert.ok(KN[message], message);
});
