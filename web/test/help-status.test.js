// What the person is told about a help request (src/session/help-status.js), on a fake clock.

import { test } from "node:test";
import assert from "node:assert/strict";

import { HelpStatus } from "../src/session/help-status.js";

function status() {
  const seen = [];
  let timers = [];
  let now = 0;
  const help = new HelpStatus(({ phase }) => seen.push(phase), {
    setTimer: (fn, ms) => {
      const id = { fn, at: now + ms };
      timers.push(id);
      return id;
    },
    clearTimer: (id) => (timers = timers.filter((t) => t !== id)),
  });
  const pass = (ms) => {
    now += ms;
    const due = timers.filter((t) => t.at <= now);
    timers = timers.filter((t) => t.at > now);
    for (const t of due) t.fn();
  };
  return { help, seen, pass };
}
const all = { status: "all", outcome: { deliveredTo: 2, recipients: 2 } };
const some = { status: "partial", outcome: { deliveredTo: 1, recipients: 2 } };
const none = { status: "none", outcome: { deliveredTo: 0, recipients: 2 } };
const nobody = { status: "no-contacts", outcome: null };
const SAYS_SENT = /\bsent to\b|recorded/i;

test("nothing is shown until the person asks for help", () => {
  const { help, seen } = status();
  assert.equal(help.text, null);
  help.connection(false);
  help.connection(true);
  assert.deepEqual(seen, []);
});

test("sending, then sent: only the server's answer says so", () => {
  const { help, seen, pass } = status();
  const press = help.press();
  assert.doesNotMatch(help.text.title, SAYS_SENT);
  assert.equal(help.text.call, false);
  help.answered(press, all);
  pass(60_000);
  assert.deepEqual(seen, ["sending", "sent"]);
  assert.match(help.text.title, /^Help request sent to 2 contacts in their VIGILIA app\./);
  assert.deepEqual([help.text.urgent, help.text.call, help.text.retry, help.text.canHide, help.reached], [false, true, null, true, true]);
});

test("a slow request says it has not been sent yet, with 112 to call, and still ends as sent", () => {
  const { help, seen, pass } = status();
  const press = help.press();
  pass(3999);
  assert.deepEqual(seen, ["sending"]);
  pass(1);
  assert.equal(help.text.title, "Your help request has not been sent yet.");
  assert.deepEqual([help.text.urgent, help.text.call, help.text.retry, help.text.canHide], [true, true, null, false]);
  help.answered(press, all);
  assert.deepEqual(seen, ["sending", "slow", "sent"]);
});

test("without a connection it never says it is sending", () => {
  const { help, seen } = status();
  help.connection(false);
  const press = help.press();
  help.failed(press, "No connection. Check your internet and try again.");
  assert.deepEqual(seen, ["slow", "failed"]);
  assert.equal(help.text.title, "Your help request was NOT sent.");
  assert.equal(help.text.reason, "No connection. Check your internet and try again.");
  assert.deepEqual([help.text.retry, help.text.call, help.text.canHide], ["Try again", true, false]);
});

test("a connection lost while sending is said at once", () => {
  const { help, seen } = status();
  help.press();
  help.connection(false);
  assert.deepEqual(seen, ["sending", "slow"]);
});

test("back online: it offers to send, and sends nothing by itself", () => {
  const { help, seen, pass } = status();
  help.connection(false);
  help.failed(help.press(), "No connection.");
  help.connection(true);
  assert.equal(help.text.title, "You are back online. Your help request was NOT sent.");
  assert.deepEqual([help.text.retry, help.text.reason], ["Send it now", ""]);
  pass(600_000);
  help.connection(false);
  assert.equal(help.text.retry, "Try again");
  assert.deepEqual(seen, ["slow", "failed", "failed-online", "failed"]);
});

test("a refusal with a working connection is a failure with its reason", () => {
  const { help } = status();
  help.failed(help.press(), "At most 10 alerts an hour.");
  assert.equal(help.phase, "failed");
  assert.equal(help.text.reason, "At most 10 alerts an hour.");
});

test("nobody to tell, and nobody reached, are said plainly", () => {
  const { help } = status();
  help.answered(help.press(), nobody);
  assert.match(help.text.title, /^Nobody was told\./);
  assert.deepEqual([help.text.urgent, help.text.retry, help.reached], [true, null, false]);
  help.answered(help.press(), none);
  assert.match(help.text.title, /reached no contact's VIGILIA app/);
  assert.deepEqual([help.text.urgent, help.text.retry, help.reached], [true, "Try again", false]);
});

test("some contacts not reached: how many, and 112", () => {
  const { help } = status();
  help.answered(help.press(), some);
  assert.match(help.text.title, /^Help request sent to 1 of 2 contacts/);
  assert.deepEqual([help.text.call, help.reached], [true, true]);
});

test("a late answer to an older press never replaces the newest one's state", () => {
  const { help, seen } = status();
  const first = help.press();
  const second = help.press();
  help.failed(first, "too late");
  assert.equal(help.phase, "sending");
  help.failed(second, "No connection.");
  help.answered(first, all); // the older one did arrive after all: said, but the newest still failed
  assert.equal(help.phase, "failed");
  assert.equal(help.text.earlier, "An earlier help request in this session did reach your contacts.");
  assert.deepEqual(seen, ["sending", "sending", "failed", "failed"]);
});

test("a request that failed after one that arrived says so", () => {
  const { help } = status();
  help.answered(help.press(), all);
  assert.equal(help.text.earlier, "");
  const press = help.press();
  assert.equal(help.text.earlier, "");
  help.failed(press, "No connection.");
  assert.notEqual(help.text.earlier, "");
  help.reset();
  help.failed(help.press(), "No connection.");
  assert.equal(help.text.earlier, "");
});

test("a failed request cannot be hidden; a settled one can", () => {
  const { help } = status();
  const press = help.press();
  help.hide();
  assert.equal(help.phase, "sending");
  help.failed(press, "No connection.");
  help.hide();
  assert.equal(help.phase, "failed");
  help.answered(help.press(), all);
  help.hide();
  assert.equal(help.text, null);
});

test("the slow timer of a settled or older request never fires", () => {
  const { help, seen, pass } = status();
  help.failed(help.press(), "x");
  pass(10_000);
  help.reset();
  pass(10_000);
  assert.deepEqual(seen, ["sending", "failed", "idle"]);
});
