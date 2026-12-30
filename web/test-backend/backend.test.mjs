// VIGILIA's backend (web/src/backend.js under firebase/firestore.rules) against the local
// emulators (Auth, Firestore) of the demo project `demo-vigilia` (no real Firebase resources):
//
//   firebase --project demo-vigilia emulators:exec --only auth,firestore "node --test web/test-backend/"
//
// Three people: Asha invites Bala and Chitra; Bala accepts. It runs the app's own backend code and
// also writes to Firestore directly, as a modified app could, to check that the rules hold the
// guarantees: the invitation flow (one-time, expiring, never self-accepted), contacts accepted only
// by themselves (P9), alerts never delivered and rate-limited, daily budgets on invitations,
// sessions and profile writes, the session-record allowlist, leaving a contact list and deleting
// one's data.

import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { deleteApp, initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth } from "firebase/auth";
import * as firestore from "firebase/firestore";

import { LIMITS, backend, inviteId, rows } from "../src/backend.js";

const {
  Timestamp, addDoc, collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, getFirestore, query, serverTimestamp,
  disableNetwork, enableNetwork, setDoc, terminate, updateDoc, where, writeBatch,
} = firestore;
const PROJECT = "demo-vigilia";
// emulators:exec names the hosts it started (firebase.json, or firebase.test.json for the Python test run).
const FIRESTORE_HOST = process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099";
const FIRESTORE = `http://${FIRESTORE_HOST}`;

function person(name) {
  const app = initializeApp({ projectId: PROJECT, apiKey: "demo-key", authDomain: `${PROJECT}.firebaseapp.com` }, name);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${AUTH_HOST}`, { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, FIRESTORE_HOST.split(":")[0], Number(FIRESTORE_HOST.split(":")[1]));
  const api = backend(firestore, db, auth);
  const call = (fn, data) => api[fn](data);
  return { name, app, auth, db, call, uid: () => auth.currentUser.uid };
}

async function rejects(promise, code) {
  await assert.rejects(promise, (error) => {
    assert.match(String(error.code), new RegExp(code), `expected ${code}, got ${error.code}: ${error.message}`);
    return true;
  });
}

/**
 * Write directly, as a modified app could, but moving the daily counter the rules require for
 * `kind` (naming `id`), so a test reaches the rule it means to check.
 */
async function counted(p, kind, id, write) {
  const ref = doc(p.db, "users", p.uid(), "limits", kind);
  const current = await getDoc(ref);
  const fresh = !current.exists() || current.get("windowStart").toMillis() + LIMITS[kind].hours * 3600_000 <= Date.now();
  const batch = writeBatch(p.db);
  batch.set(ref, {
    windowStart: fresh ? serverTimestamp() : current.get("windowStart"),
    count: fresh ? 1 : current.get("count") + 1,
    at: serverTimestamp(),
    last: id,
  });
  write(batch);
  return batch.commit();
}

/** Change a document as the emulator's owner, bypassing the rules. */
async function patch(path, fields) {
  const mask = Object.keys(fields).map((f) => `updateMask.fieldPaths=${f}`).join("&");
  const response = await fetch(`${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents/${path}?${mask}`, {
    method: "PATCH",
    headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({ fields }),
  });
  assert.equal(response.status, 200, await response.text());
}

const PAST = { timestampValue: "2020-01-01T00:00:00Z" };
const asha = person("asha");
const bala = person("bala");
const chitra = person("chitra");
const stamp = Date.now();

before(async () => {
  for (const p of [asha, bala, chitra]) {
    await createUserWithEmailAndPassword(p.auth, `${p.name}.${stamp}@example.test`, "test-password-123");
    await p.call("saveProfile", { displayName: p.name[0].toUpperCase() + p.name.slice(1) });
  }
});

// Close the clients' connections so the test process can exit.
after(async () => {
  for (const p of [asha, bala, chitra]) {
    await terminate(p.db);
    await deleteApp(p.app);
  }
});

test("rules: a profile is private and only its allowed fields can be written", async () => {
  const uid = asha.uid();
  assert.equal((await getDoc(doc(asha.db, "users", uid))).get("displayName"), "Asha");
  await rejects(getDoc(doc(bala.db, "users", uid)), "permission-denied");
  await rejects(setDoc(doc(asha.db, "users", uid), { displayName: "A", language: "en", updatedAt: serverTimestamp(), role: "admin" }), "permission-denied");
  await rejects(setDoc(doc(asha.db, "users", uid), { displayName: "A", language: "fr", updatedAt: serverTimestamp() }), "permission-denied");
  // A well-formed profile written without moving the daily counter.
  await rejects(setDoc(doc(asha.db, "users", uid), { displayName: "A", language: "en", updatedAt: serverTimestamp() }), "permission-denied");
  await rejects(counted(asha, "profile", uid, (b) => b.set(doc(asha.db, "users", uid), { displayName: "A", language: "fr", updatedAt: serverTimestamp() })), "permission-denied");
  await rejects(setDoc(doc(asha.db, "users", uid, "contacts", "x"), { status: "accepted" }), "permission-denied");
  await rejects(getDocs(collection(asha.db, "invites")), "permission-denied");
  await rejects(getDocs(collection(bala.db, "users", uid, "contacts")), "permission-denied");
});

let balaContact;
let chitraCode;

test("invitations: one-time, accepted by the contact, never by the inviter", async () => {
  const made = await asha.call("createInvite", { name: "Bala" });
  assert.ok(made.code.length >= 20);
  const stored = await getDoc(doc(asha.db, "users", asha.uid(), "contacts", made.contactId));
  assert.equal(stored.get("inviteId"), await inviteId(made.code)); // the code itself is not stored
  await rejects(asha.call("acceptInvite", { code: made.code }), "failed-precondition");
  const accepted = await bala.call("acceptInvite", { code: made.code });
  assert.equal(accepted.ownerName, "Asha");
  await rejects(chitra.call("acceptInvite", { code: made.code }), "not-found"); // used up
  const contact = await getDoc(doc(asha.db, "users", asha.uid(), "contacts", made.contactId));
  assert.equal(contact.get("status"), "accepted");
  assert.equal(contact.get("contactUid"), bala.uid());
  assert.equal(contact.get("inviteId"), undefined);
  const guarding = await getDoc(doc(bala.db, "users", bala.uid(), "guarding", asha.uid()));
  assert.equal(guarding.get("ownerName"), "Asha");
  balaContact = made.contactId;
  chitraCode = (await asha.call("createInvite", { name: "Chitra" })).code; // left pending
  await rejects(asha.call("createInvite", { name: "" }), "invalid-argument");
  await rejects(bala.call("acceptInvite", { code: "not-a-real-code-at-all" }), "not-found");
});

test("rules: nobody becomes an accepted contact without using up a valid invitation", async () => {
  const made = await asha.call("createInvite", { name: "Direct" });
  const contact = doc(chitra.db, "users", asha.uid(), "contacts", made.contactId);
  const accept = { status: "accepted", contactUid: chitra.uid(), acceptedAt: serverTimestamp(), expiresAt: firestore.deleteField(), inviteId: firestore.deleteField() };
  // Marking oneself accepted without using up the invitation and recording the link.
  await rejects(updateDoc(contact, accept), "permission-denied");
  // The inviter cannot accept for someone, or fake a contact as accepted.
  await rejects(updateDoc(doc(asha.db, "users", asha.uid(), "contacts", made.contactId), { ...accept, contactUid: bala.uid() }), "permission-denied");
  await rejects(setDoc(doc(asha.db, "users", asha.uid(), "contacts", "fake"), { name: "Fake", status: "accepted", contactUid: bala.uid(), invitedAt: serverTimestamp() }), "permission-denied");
  // Recording a link to someone who never invited you.
  await rejects(setDoc(doc(chitra.db, "users", chitra.uid(), "guarding", asha.uid()), { ownerName: "Asha", contactId: made.contactId, since: serverTimestamp() }), "permission-denied");
  // An invitation for someone else's contact list.
  const id = await inviteId("forged-code-for-someone-else");
  await rejects(setDoc(doc(chitra.db, "invites", id), { ownerUid: asha.uid(), ownerName: "Asha", contactId: made.contactId, expiresAt: Timestamp.fromMillis(Date.now() + 86400_000) }), "permission-denied");
  // Invitations longer than seven days.
  const batch = writeBatch(asha.db);
  const longId = await inviteId("a-very-long-invitation");
  const far = Timestamp.fromMillis(Date.now() + 30 * 86400_000);
  batch.set(doc(asha.db, "users", asha.uid(), "contacts", "long"), { name: "Long", status: "invited", contactUid: null, invitedAt: serverTimestamp(), expiresAt: far, inviteId: longId });
  batch.set(doc(asha.db, "invites", longId), { ownerUid: asha.uid(), ownerName: "Asha", contactId: "long", expiresAt: far });
  await rejects(batch.commit(), "permission-denied");
  await asha.call("removeContact", { contactId: made.contactId });
  await rejects(chitra.call("peekInvite", { code: made.code }), "not-found"); // withdrawn with the contact
});

test("an invitation can be previewed and declined, which removes the pending contact", async () => {
  const made = await asha.call("createInvite", { name: "Maybe" });
  assert.deepEqual(Object.keys(await chitra.call("peekInvite", { code: made.code })).sort(), ["expiresAt", "ownerName"]);
  assert.equal((await chitra.call("peekInvite", { code: made.code })).ownerName, "Asha");
  await rejects(asha.call("declineInvite", { code: made.code }), "failed-precondition");
  assert.deepEqual(await chitra.call("declineInvite", { code: made.code }), { declined: true });
  await rejects(chitra.call("peekInvite", { code: made.code }), "not-found");
  const left = await getDoc(doc(asha.db, "users", asha.uid(), "contacts", made.contactId));
  assert.equal(left.exists(), false);
});

test("invitations expire after their deadline and are then withdrawn", async () => {
  const made = await asha.call("createInvite", { name: "Late" });
  await patch(`invites/${await inviteId(made.code)}`, { expiresAt: PAST });
  await rejects(chitra.call("acceptInvite", { code: made.code }), "deadline-exceeded");
  // The rules check the contact's own deadline too, whatever the app does.
  await patch(`users/${asha.uid()}/contacts/${made.contactId}`, { expiresAt: PAST });
  await patch(`invites/${await inviteId(made.code)}`, { expiresAt: { timestampValue: new Date(Date.now() + 86400_000).toISOString() } });
  await rejects(chitra.call("acceptInvite", { code: made.code }), "permission-denied");
  assert.deepEqual(await asha.call("cleanupExpired"), { removed: 1 });
  assert.equal((await getDoc(doc(asha.db, "users", asha.uid(), "contacts", made.contactId))).exists(), false);
});

test("demo alerts are recorded, never delivered, and counted against accepted contacts only (P9)", async () => {
  const outcome = await asha.call("recordAlert", { level: 2, reason: "MANUAL_SOS", sessionId: "s1" });
  assert.equal(outcome.recipients, 1); // Bala accepted; Chitra did not
  assert.equal(outcome.delivered, false);
  const mine = await getDocs(query(collection(asha.db, "alerts"), where("ownerUid", "==", asha.uid())));
  assert.equal(mine.size, 1);
  assert.equal(mine.docs[0].get("delivered"), false);
  await rejects(getDocs(query(collection(bala.db, "alerts"), where("ownerUid", "==", asha.uid()))), "permission-denied");
  await rejects(asha.call("recordAlert", { level: 1, reason: "MANUAL_SOS", sessionId: "s1" }), "invalid-argument");
  await rejects(asha.call("recordAlert", { level: 3, reason: "<script>", sessionId: "s1" }), "invalid-argument");
  // Written directly: marked delivered, for someone else, or without moving the hourly counter.
  const base = { ownerUid: asha.uid(), sessionId: "s1", level: 2, reason: "MANUAL_SOS", delivered: false, mode: "pilot", createdAt: serverTimestamp() };
  await rejects(addDoc(collection(asha.db, "alerts"), base), "permission-denied");
  const forged = doc(collection(asha.db, "alerts"));
  const batch = writeBatch(asha.db);
  batch.set(doc(asha.db, "users", asha.uid(), "limits", "alerts"), { windowStart: serverTimestamp(), count: 1, last: forged.id });
  batch.set(forged, { ...base, delivered: true });
  await rejects(batch.commit(), "permission-denied");
  await rejects(setDoc(doc(collection(bala.db, "alerts")), { ...base }), "permission-denied");
  await rejects(updateDoc(mine.docs[0].ref, { delivered: true }), "permission-denied");
});

test("alerts are limited to 10 an hour per person, and the counter cannot be reset", async () => {
  for (let i = 0; i < 10; i++) await chitra.call("recordAlert", { level: 2, reason: "MANUAL_SOS", sessionId: "s2" });
  await rejects(chitra.call("recordAlert", { level: 2, reason: "MANUAL_SOS", sessionId: "s2" }), "resource-exhausted");
  const limit = doc(chitra.db, "users", chitra.uid(), "limits", "alerts");
  await rejects(deleteDoc(limit), "permission-denied");
  const extra = doc(collection(chitra.db, "alerts"));
  const batch = writeBatch(chitra.db);
  batch.set(limit, { windowStart: serverTimestamp(), count: 1, last: extra.id });
  batch.set(extra, { ownerUid: chitra.uid(), sessionId: "s2", level: 2, reason: "MANUAL_SOS", delivered: false, mode: "pilot", createdAt: serverTimestamp() });
  await rejects(batch.commit(), "permission-denied");
});

test("session records keep only the allowlisted fields", async () => {
  const decisions = [
    { time_s: 5, level: 0, reason: "EXPECTED_COST", p: 0.0001 },
    { time_s: 10, level: 2, reason: "MANUAL_SOS", p: 0.002 },
  ];
  assert.deepEqual(await asha.call("saveSession", { sessionId: "s1", decisions, monitoringShare: 0.98 }), { stored: 2, events: 0 });
  const saved = await getDoc(doc(asha.db, "users", asha.uid(), "sessions", "s1"));
  assert.equal(saved.get("highestLevel"), 2);
  assert.deepEqual(rows(saved.get("decisions")), decisions);
  await rejects(asha.call("saveSession", { sessionId: "s2", decisions: [{ ...decisions[0], lat: 12.97 }], monitoringShare: 1 }), "invalid-argument");
  await rejects(asha.call("saveSession", { sessionId: "s3", decisions: [{ ...decisions[0], p: 2 }], monitoringShare: 1 }), "invalid-argument");
  await rejects(asha.call("saveSession", { sessionId: "../x", decisions, monitoringShare: 1 }), "invalid-argument");
});

test("rules: session records written directly are held to the same allowlist", async () => {
  const good = {
    decisions: { time_s: [5], level: [1], reason: ["EXPECTED_COST"], p: [0.01] },
    events: { time_s: [0], kind: ["start"] },
    demo: true, monitoringShare: 1, highestLevel: 1, checks: 0, seconds: 5, savedAt: serverTimestamp(),
  };
  const session = (id) => doc(asha.db, "users", asha.uid(), "sessions", id);
  const write = (data, id = "direct") => counted(asha, "sessions", id, (b) => b.set(session(id), data));
  await write(good);
  await rejects(write({ ...good, position: [12.97, 77.59] }), "permission-denied");
  await rejects(write({ ...good, decisions: { ...good.decisions, lat: [12.97] } }), "permission-denied");
  await rejects(write({ ...good, decisions: { ...good.decisions, reason: ["I was at MG Road"] } }), "permission-denied");
  await rejects(write({ ...good, decisions: { ...good.decisions, level: [7] } }), "permission-denied");
  await rejects(write({ ...good, events: { time_s: [0], kind: ["gps"] } }), "permission-denied");
  await rejects(write({ ...good, events: { time_s: [0, 1], kind: ["start"] } }), "permission-denied");
  await rejects(setDoc(doc(bala.db, "users", asha.uid(), "sessions", "x"), good), "permission-denied");
  // Not counted, or two sessions on one count.
  await rejects(setDoc(session("direct"), good), "permission-denied");
  await rejects(counted(asha, "sessions", "two-a", (b) => b.set(session("two-a"), good).set(session("two-b"), good)), "permission-denied");
  const big = 5000;
  await write({
    ...good,
    decisions: { time_s: Array.from({ length: big }, (_, i) => i), level: Array(big).fill(0), reason: Array(big).fill("EXPECTED_COST"), p: Array(big).fill(0.001) },
  });
});

test("daily budgets: saved sessions and invitations stop at their limits, and counters cannot be bent", async () => {
  const dev = person("dev");
  await createUserWithEmailAndPassword(dev.auth, `dev.${stamp}@example.test`, "test-password-123");
  await dev.call("saveProfile", { displayName: "Dev" });
  const decisions = [{ time_s: 5, level: 0, reason: "EXPECTED_COST", p: 0.001 }];
  for (let i = 0; i < LIMITS.sessions.max; i++) await dev.call("saveSession", { sessionId: `s${i}`, decisions, monitoringShare: 1 });
  await rejects(dev.call("saveSession", { sessionId: "one-more", decisions, monitoringShare: 1 }), "resource-exhausted");
  // Going around the app: one step past the limit, or a new window before the day is over.
  const good = {
    decisions: { time_s: [5], level: [0], reason: ["EXPECTED_COST"], p: [0.001] },
    events: { time_s: [], kind: [] },
    demo: false, monitoringShare: 1, highestLevel: 0, checks: 0, seconds: 5, savedAt: serverTimestamp(),
  };
  const limit = doc(dev.db, "users", dev.uid(), "limits", "sessions");
  const now = await getDoc(limit);
  const sneak = (window, n) => {
    const batch = writeBatch(dev.db);
    batch.set(limit, { windowStart: window, count: n, at: serverTimestamp(), last: "x1" });
    batch.set(doc(dev.db, "users", dev.uid(), "sessions", "x1"), good);
    return batch.commit();
  };
  await rejects(sneak(now.get("windowStart"), now.get("count") + 1), "permission-denied");
  await rejects(sneak(serverTimestamp(), 1), "permission-denied");
  await rejects(deleteDoc(limit), "permission-denied");

  for (let i = 0; i < LIMITS.invites.max; i++) await dev.call("createInvite", { name: `Friend ${i}` });
  await rejects(dev.call("createInvite", { name: "One more" }), "resource-exhausted");
  const extra = doc(dev.db, "users", dev.uid(), "contacts", "c21");
  await rejects(
    counted(dev, "invites", "c21", (b) =>
      b.set(extra, { name: "X", status: "invited", contactUid: null, invitedAt: serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + 86400_000), inviteId: "a".repeat(64) }),
    ),
    "permission-denied",
  );
  await terminate(dev.db);
  await deleteApp(dev.app);
});

test("session timelines keep only known event kinds", async () => {
  const decisions = [{ time_s: 5, level: 1, reason: "EXPECTED_COST", p: 0.001 }];
  const events = [{ time_s: 0, kind: "start" }, { time_s: 5, kind: "check" }, { time_s: 6, kind: "reply_ok" }];
  const saved = await asha.call("saveSession", { sessionId: "d1", decisions, events, monitoringShare: 1, demo: true, startedAt: new Date().toISOString() });
  assert.deepEqual(saved, { stored: 1, events: 3 });
  const stored = await getDoc(doc(asha.db, "users", asha.uid(), "sessions", "d1"));
  assert.equal(stored.get("checks"), 1);
  assert.equal(stored.get("demo"), true);
  assert.deepEqual(rows(stored.get("events")), events);
  await rejects(asha.call("saveSession", { sessionId: "d2", decisions, events: [{ time_s: 1, kind: "gps", lat: 12.9 }], monitoringShare: 1 }), "invalid-argument");
  await rejects(asha.call("saveSession", { sessionId: "d3", decisions, events: [{ time_s: 1, kind: "teleport" }], monitoringShare: 1 }), "invalid-argument");
  await rejects(asha.call("saveSession", { sessionId: "d4", decisions, monitoringShare: 1, startedAt: "2001-01-01T00:00:00Z" }), "invalid-argument");
});

test("the agreement and the automatic help switch are the only extra profile fields", async () => {
  const uid = asha.uid();
  await asha.call("saveProfile", { displayName: "Asha", extra: { demoAcknowledged: true } });
  assert.equal((await getDoc(doc(asha.db, "users", uid))).get("demoAcknowledged"), true);
  const bad = { displayName: "Asha", language: "en", demoAcknowledged: "yes", updatedAt: serverTimestamp() };
  await rejects(counted(asha, "profile", uid, (b) => b.set(doc(asha.db, "users", uid), bad)), "permission-denied");
});

test("live help requests reach accepted contacts' inboxes; the engine alone and demos never do", async () => {
  const inbox = (p, id) => doc(p.db, "users", p.uid(), "inbox", id);
  // Asha asks for help in a live session: Bala (accepted) receives it, Chitra (pending) does not.
  const sos = await asha.call("recordAlert", { level: 2, reason: "MANUAL_SOS", sessionId: "live1", live: true });
  assert.equal(sos.delivered, true);
  assert.equal(sos.deliveredTo, 1);
  const got = await getDoc(inbox(bala, sos.alertId));
  assert.equal(got.get("fromName"), "Asha");
  assert.equal(got.get("reason"), "MANUAL_SOS");
  assert.equal(got.get("location"), null);
  await rejects(getDoc(doc(chitra.db, "users", bala.uid(), "inbox", sos.alertId)), "permission-denied");
  assert.equal((await getDoc(inbox(chitra, sos.alertId))).exists(), false);

  // The engine on its own, and the demo, only record.
  const engine = await asha.call("recordAlert", { level: 2, reason: "EXPECTED_COST", sessionId: "live1", live: true });
  const demo = await asha.call("recordAlert", { level: 2, reason: "MANUAL_SOS", sessionId: "d1" });
  assert.equal(engine.delivered, false);
  assert.equal(demo.delivered, false);
  assert.equal((await getDoc(inbox(bala, engine.alertId))).exists(), false);

  // Location only after the person approves sharing (with moving trail, bounded to 30 points).
  const trail = [
    { lat: 13.0650, lon: 77.4420, accuracy: 15, at: Date.now() - 60_000 },
    { lat: 13.0657, lon: 77.4425, accuracy: 12, at: Date.now() },
  ];
  assert.deepEqual(await asha.call("shareLocation", { alertId: sos.alertId, lat: 13.0657, lon: 77.4425, accuracy: 12, trail }), { shared: 1, trailLength: 2 });
  const afterShare = await getDoc(inbox(bala, sos.alertId));
  assert.deepEqual(afterShare.get("location"), { lat: 13.0657, lon: 77.4425, accuracy: 12 });
  assert.equal(afterShare.get("locationTrail").length, 2);
  await rejects(asha.call("shareLocation", { alertId: engine.alertId, lat: 13, lon: 77, accuracy: 10 }), "failed-precondition");
  // Rules reject oversized trails (> 30) and non-empty trails when stopping sharing.
  const tooBig = Array.from({ length: 31 }, () => ({ lat: 13, lon: 77, accuracy: 10, at: Date.now() }));
  await rejects(updateDoc(doc(asha.db, "users", bala.uid(), "inbox", sos.alertId), { location: { lat: 13, lon: 77, accuracy: 10 }, locationAt: serverTimestamp(), locationTrail: tooBig }), "permission-denied");
  await rejects(updateDoc(doc(asha.db, "users", bala.uid(), "inbox", sos.alertId), { location: null, locationAt: null, locationTrail: trail }), "permission-denied");
  // Stopping sharing clears location and trail while keeping the help request visible.
  assert.deepEqual(await asha.call("stopSharingLocation", { alertId: sos.alertId }), { cleared: 1 });
  const afterStop = await getDoc(inbox(bala, sos.alertId));
  assert.equal(afterStop.get("location"), null);
  assert.deepEqual(afterStop.get("locationTrail"), []);
  // Data export returns the caller's own records (0 writes).
  const exported = await asha.call("exportMyData");
  assert.equal(exported.schema, "vigilia-export-v1");
  assert.equal(exported.profile.displayName, "Asha");
  assert.ok(exported.alerts.some((a) => a.id === sos.alertId));
  assert.ok(exported.sessions.length >= 1);

  // Going around the app.
  const entry = { fromUid: asha.uid(), fromName: "Asha", level: 2, reason: "MANUAL_SOS", sessionId: "x", createdAt: serverTimestamp(), location: null, locationAt: null };
  await rejects(setDoc(doc(asha.db, "users", chitra.uid(), "inbox", sos.alertId), entry), "permission-denied"); // not her contact
  await rejects(setDoc(doc(asha.db, "users", bala.uid(), "inbox", engine.alertId), entry), "permission-denied"); // not delivered
  await rejects(setDoc(doc(chitra.db, "users", bala.uid(), "inbox", "fake"), { ...entry, fromUid: chitra.uid() }), "permission-denied");
  await rejects(updateDoc(doc(asha.db, "users", bala.uid(), "inbox", sos.alertId), { level: 4 }), "permission-denied");
  await rejects(updateDoc(doc(asha.db, "users", bala.uid(), "inbox", sos.alertId), { location: { lat: 999, lon: 0, accuracy: 1 }, locationAt: serverTimestamp() }), "permission-denied");
  const forged = doc(collection(asha.db, "alerts"));
  const batch = writeBatch(asha.db);
  const limit = await getDoc(doc(asha.db, "users", asha.uid(), "limits", "alerts"));
  batch.set(doc(asha.db, "users", asha.uid(), "limits", "alerts"), { windowStart: limit.get("windowStart"), count: limit.get("count") + 1, last: forged.id });
  batch.set(forged, { ownerUid: asha.uid(), sessionId: "x", level: 2, reason: "EXPECTED_COST", delivered: true, mode: "live", recipientUids: [bala.uid()], createdAt: serverTimestamp() });
  await rejects(batch.commit(), "permission-denied"); // the engine alone can't be marked delivered

  // Bala marks it as seen.
  assert.deepEqual(await bala.call("dismissAlert", { alertId: sos.alertId }), { dismissed: true });
  assert.equal((await getDoc(inbox(bala, sos.alertId))).exists(), false);
  // Asha sees that; nobody else can say so, and Bala can say nothing for others or change anything else.
  const alertOf = (p, id = sos.alertId) => doc(p.db, "alerts", id);
  assert.deepEqual((await getDoc(alertOf(asha))).get("seenBy"), [bala.uid()]);
  await rejects(updateDoc(alertOf(chitra), { seenBy: [bala.uid(), chitra.uid()] }), "permission-denied");
  await rejects(updateDoc(alertOf(asha), { seenBy: [] }), "permission-denied");
  await rejects(updateDoc(alertOf(bala), { seenBy: [] }), "permission-denied");
  await rejects(updateDoc(alertOf(bala), { seenBy: [bala.uid(), chitra.uid()] }), "permission-denied");
  await rejects(updateDoc(alertOf(bala), { level: 4 }), "permission-denied");
});

test("a countdown sends help only for somebody who switched it on beforehand", async () => {
  const countdown = { level: 2, reason: "COUNTDOWN", sessionId: "cd", live: true };
  const uid = asha.uid();
  /** The same alert without the app's own check. */
  const direct = async () => {
    const ref = doc(collection(asha.db, "alerts")), limit = doc(asha.db, "users", uid, "limits", "alerts"), now = await getDoc(limit), batch = writeBatch(asha.db);
    batch.set(limit, { windowStart: now.get("windowStart"), count: now.get("count") + 1, last: ref.id });
    batch.set(ref, { ownerUid: uid, sessionId: "cd", level: 2, reason: "COUNTDOWN", delivered: true, mode: "live", recipientUids: [bala.uid()], createdAt: serverTimestamp() });
    return batch.commit();
  };
  await rejects(asha.call("recordAlert", countdown), "permission-denied");
  await rejects(direct(), "permission-denied");
  await asha.call("saveProfile", { displayName: "Asha", extra: { autoHelp: true } });
  const sent = await asha.call("recordAlert", countdown);
  assert.equal(sent.deliveredTo, 1);
  assert.equal((await getDoc(doc(bala.db, "users", bala.uid(), "inbox", sent.alertId))).get("reason"), "COUNTDOWN");
  await asha.call("saveProfile", { displayName: "Asha", extra: { autoHelp: false } });
  await rejects(direct(), "permission-denied");
});

test("one contact who has seen it, or whose link is broken, never cuts off the others", async () => {
  const [owner, one, two] = [person("owner"), person("one"), person("two")];
  for (const p of [owner, one, two]) {
    await createUserWithEmailAndPassword(p.auth, `${p.name}.${stamp}@example.test`, "test-password-123");
    await p.call("saveProfile", { displayName: p.name });
  }
  for (const p of [one, two]) await p.call("acceptInvite", { code: (await owner.call("createInvite", { name: p.name })).code });
  const inbox = (p, id) => getDoc(doc(p.db, "users", p.uid(), "inbox", id));
  const sos = await owner.call("recordAlert", { level: 2, reason: "MANUAL_SOS", sessionId: "two", live: true });
  assert.equal(sos.deliveredTo, 2);

  // One marks it as seen: Two still gets the position, and Two's copy is still cleared at the end.
  await one.call("dismissAlert", { alertId: sos.alertId });
  assert.equal((await owner.call("shareLocation", { alertId: sos.alertId, lat: 12.97, lon: 77.59, accuracy: 10 })).shared, 1);
  assert.deepEqual((await inbox(two, sos.alertId)).get("location"), { lat: 12.97, lon: 77.59, accuracy: 10 });
  assert.deepEqual(await owner.call("stopSharingLocation", { alertId: sos.alertId }), { cleared: 1 });
  assert.equal((await inbox(two, sos.alertId)).get("location"), null);

  assert.deepEqual((await getDoc(doc(owner.db, "alerts", sos.alertId))).get("seenBy"), [one.uid()], "the sender is shown who has seen it");

  // The sender takes it back: it leaves Two's app. Nobody else can do that, or say that somebody saw it.
  await rejects(two.call("withdrawAlert", { alertId: sos.alertId }), "not-found|permission-denied");
  await rejects(updateDoc(doc(two.db, "alerts", sos.alertId), { seenBy: [one.uid(), "somebody"] }), "permission-denied");
  await owner.call("withdrawAlert", { alertId: sos.alertId });
  assert.equal((await inbox(two, sos.alertId)).exists(), false);

  // One's side of the link is gone (a half-finished removal): Two still gets the next request.
  const gone = await fetch(`${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents/users/${one.uid()}/guarding/${owner.uid()}`, { method: "DELETE", headers: { Authorization: "Bearer owner" } });
  assert.equal(gone.status, 200);
  const next = await owner.call("recordAlert", { level: 2, reason: "MANUAL_SOS", sessionId: "two", live: true });
  assert.deepEqual([next.deliveredTo, next.recipients], [1, 2]);
  assert.equal((await inbox(two, next.alertId)).exists(), true);
  for (const p of [owner, one, two]) {
    await terminate(p.db);
    await deleteApp(p.app);
  }
});

test("without a connection nothing is guessed: help, export and delete fail instead of reading an empty list", async () => {
  const lost = person("lost");
  await createUserWithEmailAndPassword(lost.auth, `lost.${stamp}@example.test`, "test-password-123");
  await lost.call("saveProfile", { displayName: "Lost" });
  await bala.call("acceptInvite", { code: (await lost.call("createInvite", { name: "Bala" })).code });
  await disableNetwork(lost.db);
  for (const [fn, data] of [["recordAlert", { level: 2, reason: "MANUAL_SOS", sessionId: "l1", live: true }], ["exportMyData"], ["deleteMyData"], ["dismissAllAlerts"]]) {
    await rejects(lost.call(fn, data), "unavailable");
  }
  await enableNetwork(lost.db);
  const exported = await lost.call("exportMyData");
  assert.equal(exported.contacts.length, 1); // nothing was deleted or recorded meanwhile
  assert.equal(exported.alerts.length, 0);
  assert.equal((await lost.call("recordAlert", { level: 2, reason: "MANUAL_SOS", sessionId: "l1", live: true })).deliveredTo, 1);
  assert.deepEqual(await lost.call("deleteMyData"), { deleted: true });
  assert.equal((await getDoc(doc(bala.db, "users", bala.uid(), "guarding", lost.uid()))).exists(), false);
  await terminate(lost.db);
  await deleteApp(lost.app);
});

test("a contact can leave, and only the two people involved can end a link", async () => {
  const uid = asha.uid();
  await rejects(chitra.call("removeContact", { ownerUid: uid, contactId: balaContact }), "permission-denied");
  assert.deepEqual(await bala.call("removeContact", { ownerUid: uid, contactId: balaContact }), { removed: true });
  assert.equal((await getDoc(doc(asha.db, "users", uid, "contacts", balaContact))).exists(), false);
  assert.equal((await getDoc(doc(bala.db, "users", bala.uid(), "guarding", uid))).exists(), false);
});

test("deleting my data removes my profile, contacts, sessions, alerts and invitations", async () => {
  // Bala looks out for Asha again, so deleting reaches across the link.
  const made = await asha.call("createInvite", { name: "Bala" });
  await bala.call("acceptInvite", { code: made.code });
  const uid = asha.uid();
  assert.deepEqual(await asha.call("deleteMyData"), { deleted: true });
  assert.equal((await getDoc(doc(asha.db, "users", uid))).exists(), false);
  for (const name of ["contacts", "sessions", "limits"]) assert.equal((await getDocs(collection(asha.db, "users", uid, name))).size, 0, name);
  assert.equal((await getDocs(query(collection(asha.db, "alerts"), where("ownerUid", "==", uid)))).size, 0);
  assert.equal((await getDoc(doc(bala.db, "users", bala.uid(), "guarding", uid))).exists(), false);
  await rejects(chitra.call("acceptInvite", { code: chitraCode }), "not-found"); // pending invitation gone
});

test("someone who is a contact can delete their data too", async () => {
  const made = await chitra.call("createInvite", { name: "Bala" });
  await bala.call("acceptInvite", { code: made.code });
  assert.deepEqual(await bala.call("deleteMyData"), { deleted: true });
  const left = await getDocs(collection(chitra.db, "users", chitra.uid(), "contacts"));
  assert.equal(left.docs.filter((d) => d.get("contactUid") === bala.uid()).length, 0);
});
