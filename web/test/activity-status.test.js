// What the Activity page says about help requests (src/session/activity-status.js).

import { test } from "node:test";
import assert from "node:assert/strict";

import { alertStatus, eventStatus } from "../src/session/activity-status.js";

const text = (status) => status?.[0] ?? null;
const session = { id: "s1", demo: false, start: 1000 };
const alert = (more) => ({ sessionId: "s1", reason: "MANUAL_SOS", delivered: true, ...more });

test("a contact alert says whether it was passed on", () => {
  assert.equal(text(alertStatus({ delivered: true })), "Sent to your contacts");
  assert.equal(text(alertStatus({ delivered: false })), "Recorded only");
  assert.equal(text(alertStatus({})), "Recorded only");
});

test("asking for help was sent only if this session's alert for it was", () => {
  assert.equal(text(eventStatus("sos", session, [alert()])), "Sent to your contacts");
  assert.equal(text(eventStatus("reply_help", session, [alert({ reason: "HELP_REPLY" })])), "Sent to your contacts");
  assert.equal(text(eventStatus("emergency_confirmed", session, [alert({ reason: "HUMAN_CONFIRMED" })])), "Sent to your contacts");
  for (const alerts of [[], [alert({ delivered: false })], [alert({ sessionId: "s2" })], [alert({ reason: "HELP_REPLY" })]]) {
    assert.equal(text(eventStatus("sos", session, alerts)), "Not sent");
  }
});

test("nothing is claimed about a demo, or a session older than the alerts that were loaded", () => {
  assert.equal(text(eventStatus("sos", { ...session, demo: true }, [])), "Recorded only");
  assert.equal(text(eventStatus("sos", session, [alert({ sessionId: "later" })], 5000)), "Recorded only");
  assert.equal(text(eventStatus("sos", { ...session, start: 6000 }, [alert({ sessionId: "later" })], 5000)), "Not sent");
});

test("other events keep their own status", () => {
  for (const kind of ["check", "reply_ok", "location_approved", "location_declined", "dialler_opened"]) {
    assert.equal(eventStatus(kind, session, [alert()]), null);
  }
});
