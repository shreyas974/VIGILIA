// Help the person asks for (a help reply, SOS, a confirmed emergency) reaches their accepted
// contacts even after the engine raised a record-only alert on its own, which uses up the guard's
// one alert; alerts from the evidence alone are never delivered.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { configFromJson, Level } from "../src/types.js";
import { SessionController } from "../src/session/controller.js";
import { HelpDelivery, backgroundAlert, deliveryStatus, explicitAlert } from "../src/session/help-request.js";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const config = configFromJson(JSON.parse(readFileSync(join(repo, "docs", "models", "engine_v1.json"), "utf8")).config);
const contacts = [{ id: "c1", accepted: true }, { id: "c2", accepted: false }, { id: "c3", accepted: true }];
const DELIVERABLE = ["MANUAL_SOS", "HELP_REPLY", "HUMAN_CONFIRMED"]; // backend.js: only these are delivered

const loud = { update: () => ({ available: true, llr: 6 }) };

/** A session whose strong sound makes the engine alert contacts on its own; returns it and that decision. */
function autoAlerted() {
  const s = new SessionController({ config, experts: { sound: loud, movement: { update: () => ({ available: true, llr: 0 }) } }, contacts: () => contacts });
  for (let t = 5; t <= 1800; t += 5) {
    const d = s.update(t);
    if (d.actions.some((a) => a.kind === "alert_contacts")) return { s, auto: d };
  }
  assert.fail("the engine never alerted contacts on its own");
}

/** A fake recordAlert that writes every recipient's inbox entry unless told otherwise. */
function backend({ written = (p) => (DELIVERABLE.includes(p.reason) ? 2 : 0) } = {}) {
  const calls = [];
  const send = async (payload) => {
    calls.push(payload);
    const deliver = DELIVERABLE.includes(payload.reason);
    return { alertId: `a${calls.length}`, recipients: 2, delivered: written(payload) > 0, deliveredTo: deliver ? written(payload) : 0 };
  };
  return { calls, send };
}

test("automatic L2 alert uses the guard's one alert, and explicit help is still sent to accepted contacts", async () => {
  const { s, auto } = autoAlerted();
  assert.ok(auto.level >= Level.L2);
  assert.ok(!DELIVERABLE.includes(auto.reason), "the automatic alert is record-only");
  const help = s.reply(auto.timeS + 2, "help");
  assert.equal(help.reason, "HELP_REPLY");
  // The bug: the guard drops the alert because contacts were already (record-only) alerted.
  assert.ok(!help.actions.some((a) => a.kind === "alert_contacts"));

  const alert = explicitAlert(help, contacts);
  assert.deepEqual(alert, { level: Level.L3, reason: "HELP_REPLY", recipients: ["c1", "c3"] }); // accepted only (P9)
  const { calls, send } = backend();
  const delivery = new HelpDelivery(send);
  assert.equal((await delivery.background(backgroundAlert(auto))).deliveredTo, 0);
  const result = await delivery.explicit(alert);
  assert.equal(result.status, "all");
  assert.deepEqual(calls.map((c) => c.reason), [auto.reason, "HELP_REPLY"]);
  for (const c of calls) assert.deepEqual(Object.keys(c).sort(), ["level", "reason"]); // no location or anything else
});

test("a confirmed emergency after an automatic alert is sent too, and never adds a dialler call", () => {
  const { s, auto } = autoAlerted();
  const confirmed = s.confirm(auto.timeS + 2);
  assert.equal(confirmed.level, Level.L4);
  assert.ok(!confirmed.actions.some((a) => a.kind === "alert_contacts"));
  assert.deepEqual(explicitAlert(confirmed, contacts), { level: Level.L4, reason: "HUMAN_CONFIRMED", recipients: ["c1", "c3"] });
});

test("background ticks never deliver, and are never turned into a help request", async () => {
  const { auto } = autoAlerted();
  assert.equal(explicitAlert(auto, contacts), null); // not a reason the person chose
  // Even a decision carrying a deliverable reason is refused on the background path.
  assert.equal(backgroundAlert({ level: 3, reason: "HELP_REPLY", actions: [{ kind: "alert_contacts", recipients: ["c1"] }] }), null);
  assert.equal(backgroundAlert({ level: 1, reason: "EXPECTED_COST", actions: [{ kind: "send_check", recipients: [] }] }), null);
  const { calls, send } = backend();
  const delivery = new HelpDelivery(send);
  const outcome = await delivery.background(backgroundAlert(auto));
  assert.equal(outcome.deliveredTo, 0);
  assert.equal(delivery.delivered, null);
  assert.equal(calls.length, 1);
});

test("explicit help without an accepted contact sends nothing", async () => {
  const sos = { level: 2, reason: "MANUAL_SOS", actions: [{ kind: "alert_contacts", recipients: [] }] };
  const alert = explicitAlert(sos, [{ id: "c2", accepted: false }]);
  assert.deepEqual(alert.recipients, []);
  const { calls, send } = backend();
  assert.equal((await new HelpDelivery(send).explicit(alert)).status, "no-contacts");
  assert.equal(calls.length, 0);
});

test("explicit help is not lost behind a record-only write in flight", async () => {
  let release;
  const calls = [];
  const send = (payload) => {
    calls.push(payload);
    if (payload.reason === "EXPECTED_COST") return new Promise((r) => (release = () => r({ alertId: "bg", recipients: 2, delivered: false, deliveredTo: 0 })));
    return Promise.resolve({ alertId: "help", recipients: 2, delivered: true, deliveredTo: 2 });
  };
  const delivery = new HelpDelivery(send);
  const bg = delivery.background({ level: 2, reason: "EXPECTED_COST", recipients: ["c1", "c3"] });
  const help = await delivery.explicit({ level: 3, reason: "HELP_REPLY", recipients: ["c1", "c3"] });
  assert.equal(help.status, "all");
  assert.equal(help.outcome.alertId, "help");
  release();
  await bg;
  assert.deepEqual(calls.map((c) => c.reason), ["EXPECTED_COST", "HELP_REPLY"]);
});

test("a background write is skipped while explicit help is in flight", async () => {
  let release;
  const calls = [];
  const send = (payload) => {
    calls.push(payload);
    return new Promise((r) => (release = () => r({ alertId: "help", recipients: 2, delivered: true, deliveredTo: 2 })));
  };
  const delivery = new HelpDelivery(send);
  const help = delivery.explicit({ level: 3, reason: "HELP_REPLY", recipients: ["c1"] });
  assert.equal(await delivery.background({ level: 2, reason: "EXPECTED_COST", recipients: ["c1"] }), null);
  release();
  await help;
  assert.equal(calls.length, 1);
});

/** A recordAlert whose writes finish only when the test says so (by call index). */
function held() {
  const calls = [];
  const pending = [];
  const send = (payload) => {
    calls.push(payload);
    return new Promise((resolve, reject) => pending.push({ resolve, reject }));
  };
  const finish = (i) => pending[i].resolve({ alertId: `a${i + 1}`, recipients: 2, delivered: true, deliveredTo: 2 });
  const fail = (i) => pending[i].reject(new Error("offline"));
  return { calls, send, finish, fail };
}
const settle = () => new Promise((r) => setImmediate(r));
const SOS = { level: 2, reason: "MANUAL_SOS", recipients: ["c1", "c3"] };
const HELP = { level: 3, reason: "HELP_REPLY", recipients: ["c1", "c3"] };
const CONFIRMED = { level: 4, reason: "HUMAN_CONFIRMED", recipients: ["c1", "c3"] };

test("a help reply or confirmation is deduplicated while in flight and after inbox entries were written", async () => {
  const { calls, send, finish } = held();
  const delivery = new HelpDelivery(send);
  const first = delivery.explicit(HELP);
  const second = delivery.explicit(CONFIRMED);
  finish(0);
  assert.equal((await first).outcome.alertId, "a1");
  assert.equal((await second).outcome.alertId, "a1");
  const third = await delivery.explicit(CONFIRMED);
  assert.equal(third.repeat, true);
  assert.equal(calls.length, 1);
});

test("a manual SOS after an earlier help request completed is a new send (P2)", async () => {
  const { calls, send } = backend();
  const delivery = new HelpDelivery(send);
  assert.equal((await delivery.explicit(HELP)).outcome.alertId, "a1");
  const sos = await delivery.explicit(SOS);
  assert.equal(sos.status, "all");
  assert.equal(sos.outcome.alertId, "a2");
  assert.equal(sos.repeat, undefined);
  const again = await delivery.explicit(SOS); // a separate press later is sent again
  assert.equal(again.outcome.alertId, "a3");
  assert.deepEqual(calls.map((c) => c.reason), ["HELP_REPLY", "MANUAL_SOS", "MANUAL_SOS"]);
  assert.equal((await delivery.explicit(HELP)).repeat, true); // a help reply still reuses
  assert.equal(calls.length, 3);
});

test("repeated SOS presses are coalesced only while that SOS is in flight", async () => {
  const { calls, send, finish } = held();
  const delivery = new HelpDelivery(send);
  const first = delivery.explicit(SOS);
  const second = delivery.explicit(SOS);
  assert.equal(calls.length, 1);
  finish(0);
  assert.equal((await first).outcome.alertId, "a1");
  assert.equal((await second).outcome.alertId, "a1");
  const third = delivery.explicit(SOS);
  assert.equal(calls.length, 2);
  finish(1);
  assert.equal((await third).outcome.alertId, "a2");
});

test("an SOS pressed while a different explicit request is in flight is queued once, then sent", async () => {
  const { calls, send, finish } = held();
  const delivery = new HelpDelivery(send);
  const help = delivery.explicit(HELP);
  const sos = delivery.explicit(SOS);
  const sosAgain = delivery.explicit(SOS);
  assert.equal(await Promise.race([sos.then(() => "settled"), settle().then(() => "waiting")]), "waiting");
  assert.equal(calls.length, 1); // not sent alongside, not discarded
  finish(0);
  assert.equal((await help).outcome.alertId, "a1");
  await settle();
  assert.equal(calls.length, 2);
  finish(1);
  assert.equal((await sos).outcome.alertId, "a2");
  assert.equal((await sosAgain).outcome.alertId, "a2"); // one queued SOS for every press meanwhile
  assert.deepEqual(calls.map((c) => c.reason), ["HELP_REPLY", "MANUAL_SOS"]);
});

test("a queued SOS is sent even if the request ahead failed, and a failed SOS is never retried by itself", async () => {
  const { calls, send, finish, fail } = held();
  const delivery = new HelpDelivery(send);
  const confirmed = delivery.explicit(CONFIRMED);
  const sos = delivery.explicit(SOS);
  fail(0);
  await assert.rejects(confirmed, /offline/);
  await settle();
  assert.equal(calls.length, 2);
  fail(1);
  await assert.rejects(sos, /offline/);
  await settle();
  assert.equal(calls.length, 2); // no automatic retry
  const next = delivery.explicit(SOS); // the person's next press is sent
  finish(2);
  assert.equal((await next).outcome.alertId, "a3");
});

test("a background write is skipped while an SOS is queued", async () => {
  const { calls, send, finish } = held();
  const delivery = new HelpDelivery(send);
  const help = delivery.explicit(HELP);
  const sos = delivery.explicit(SOS);
  finish(0);
  await help;
  assert.equal(await delivery.background({ level: 2, reason: "EXPECTED_COST", recipients: ["c1"] }), null);
  await settle();
  finish(1);
  await sos;
  assert.deepEqual(calls.map((c) => c.reason), ["HELP_REPLY", "MANUAL_SOS"]);
});

test("explicit help that reached no inbox, or failed, is sent again on the next explicit action", async () => {
  let written = 0;
  const { calls, send } = backend({ written: () => written });
  const delivery = new HelpDelivery(send);
  assert.equal((await delivery.explicit({ level: 3, reason: "HELP_REPLY", recipients: ["c1", "c3"] })).status, "none");
  written = 2;
  assert.equal((await delivery.explicit({ level: 2, reason: "MANUAL_SOS", recipients: ["c1", "c3"] })).status, "all");
  assert.equal(calls.length, 2);

  let fail = true;
  const retry = new HelpDelivery(async () => {
    if (fail) throw new Error("offline");
    return { alertId: "ok", recipients: 1, delivered: true, deliveredTo: 1 };
  });
  await assert.rejects(retry.explicit({ level: 2, reason: "MANUAL_SOS", recipients: ["c1"] }), /offline/);
  fail = false;
  assert.equal((await retry.explicit({ level: 2, reason: "MANUAL_SOS", recipients: ["c1"] })).status, "all");
});

test("delivery status counts inbox entries written, not reads", () => {
  assert.equal(deliveryStatus({ recipients: 3, deliveredTo: 0 }), "none");
  assert.equal(deliveryStatus({ recipients: 3, deliveredTo: 1 }), "partial");
  assert.equal(deliveryStatus({ recipients: 3, deliveredTo: 3 }), "all");
});
