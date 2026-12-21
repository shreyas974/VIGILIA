// Firestore security rules (firebase/firestore.rules) against the emulator, with
// @firebase/rules-unit-testing. Run with `npm run test:rules` (starts its own Firestore emulator),
// or `node --test test-rules/` while an emulator is already running on 127.0.0.1:8080.
//
// SYNTHETIC DATA: users "alice" and "bob" exist only in this emulator project
// (demo-vigilia-rules), which is cleared before every test and never reaches real Firebase.

import { after, before, beforeEach, test } from "node:test";
import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import {
  Timestamp, collection, doc, getDoc, getDocs, serverTimestamp, setDoc, writeBatch,
} from "firebase/firestore";

const MAX_ALERTS_PER_HOUR = 10; // web/src/backend.js
const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").split(":");
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-vigilia-rules",
    firestore: { rules: readFileSync(new URL("../../firebase/firestore.rules", import.meta.url), "utf8"), host, port: Number(port) },
  });
});
beforeEach(() => env.clearFirestore());
after(() => env?.cleanup());

const as = (uid) => env.authenticatedContext(uid).firestore();
const hex = (n) => n.toString(16).padStart(64, "0");
const HOUR = 3600 * 1000;

/** Alice's own profile, written with its daily counter in the same batch, as the app does. */
function profileBatch(db, uid, extra = {}) {
  const batch = writeBatch(db);
  batch.set(doc(db, "users", uid), { displayName: "Alice", language: "en", updatedAt: serverTimestamp(), ...extra });
  batch.set(doc(db, "users", uid, "limits", "profile"), { windowStart: serverTimestamp(), count: 1, at: serverTimestamp(), last: uid });
  return batch;
}

/** An alert and its hourly counter in one batch (the counter's previous state is read first). */
async function alertBatch(db, uid, alertId, fields = {}) {
  const counter = await getDoc(doc(db, "users", uid, "limits", "alerts"));
  const batch = writeBatch(db);
  batch.set(doc(db, "alerts", alertId), {
    ownerUid: uid, sessionId: "s1", level: 3, reason: "EXPECTED_COST", delivered: false, mode: "live",
    recipientUids: [], createdAt: serverTimestamp(), ...fields,
  });
  batch.set(doc(db, "users", uid, "limits", "alerts"), counter.exists()
    ? { windowStart: counter.get("windowStart"), count: counter.get("count") + 1, last: alertId }
    : { windowStart: serverTimestamp(), count: 1, last: alertId });
  return batch;
}

/** A pending contact in `slot`, its invitation and the daily invite counter, as createInvite writes them. */
function inviteBatch(db, uid, slot, inviteId, expiresAt = Timestamp.fromMillis(Date.now() + 7 * 24 * HOUR - 60_000)) {
  const batch = writeBatch(db);
  batch.set(doc(db, "users", uid, "contacts", slot), { name: "Bob", status: "invited", contactUid: null, invitedAt: serverTimestamp(), expiresAt, inviteId });
  batch.set(doc(db, "invites", inviteId), { ownerUid: uid, ownerName: "Alice", contactId: slot, expiresAt });
  batch.set(doc(db, "users", uid, "limits", "invites"), { windowStart: serverTimestamp(), count: 1, at: serverTimestamp(), last: slot });
  return batch;
}

/** Bob accepting Alice's invitation in slot c00, as acceptInvite writes it. */
function acceptBatch(db, inviteId, invitedAt) {
  const batch = writeBatch(db);
  batch.set(doc(db, "users", "alice", "contacts", "c00"), { name: "Bob", status: "accepted", contactUid: "bob", invitedAt, acceptedAt: serverTimestamp() });
  batch.delete(doc(db, "invites", inviteId));
  batch.set(doc(db, "users", "bob", "guarding", "alice"), { ownerName: "Alice", contactId: "c00", since: serverTimestamp() });
  return batch;
}

/** Seeds Alice's invitation directly (rules off), with any expiry, for the accept tests. */
async function seedInvite(expiresAt) {
  const invitedAt = Timestamp.fromMillis(Date.now() - HOUR);
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "users", "alice", "contacts", "c00"), { name: "Bob", status: "invited", contactUid: null, invitedAt, expiresAt, inviteId: hex(7) });
    await setDoc(doc(db, "invites", hex(7)), { ownerUid: "alice", ownerName: "Alice", contactId: "c00", expiresAt });
  });
  return invitedAt;
}

test("the owner can write and read their own profile", async () => {
  const db = as("alice");
  await assertSucceeds(profileBatch(db, "alice").commit());
  await assertSucceeds(getDoc(doc(db, "users", "alice")));
});

test("another user can neither read nor write someone's profile", async () => {
  await profileBatch(as("alice"), "alice").commit();
  const bob = as("bob");
  await assertFails(getDoc(doc(bob, "users", "alice")));
  await assertFails(profileBatch(bob, "alice").commit());
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "users", "alice")));
});

test("profiles reject unknown fields and over-long names", async () => {
  await assertFails(profileBatch(as("alice"), "alice", { isAdmin: true }).commit());
  await assertFails(profileBatch(as("alice"), "alice", { displayName: "x".repeat(61) }).commit());
});

test("the owner can create and read an alert; others cannot read it", async () => {
  const alice = as("alice");
  await assertSucceeds((await alertBatch(alice, "alice", "a1")).commit());
  await assertSucceeds(getDoc(doc(alice, "alerts", "a1")));
  await assertFails(getDoc(doc(as("bob"), "alerts", "a1")));
});

test("alerts with a wrong uid, a spoofed time or an extra field are denied", async () => {
  const alice = as("alice");
  await assertFails((await alertBatch(alice, "alice", "a1", { ownerUid: "bob" })).commit());
  await assertFails((await alertBatch(alice, "alice", "a2", { createdAt: Timestamp.fromMillis(Date.now() - HOUR) })).commit());
  await assertFails((await alertBatch(alice, "alice", "a3", { note: "extra" })).commit());
  await assertFails((await alertBatch(alice, "alice", "a4", { reason: "MADE_UP" })).commit());
  // Bob cannot write an alert in Alice's name either.
  await assertFails((await alertBatch(as("bob"), "bob", "a5", { ownerUid: "alice" })).commit());
});

test(`the ${MAX_ALERTS_PER_HOUR + 1}th alert in an hour is denied`, async () => {
  const alice = as("alice");
  for (let i = 1; i <= MAX_ALERTS_PER_HOUR; i += 1) await assertSucceeds((await alertBatch(alice, "alice", `a${i}`)).commit());
  await assertFails((await alertBatch(alice, "alice", "a-over")).commit());
  // Nor can the counter be reset by hand within the hour.
  const reset = writeBatch(alice);
  reset.set(doc(alice, "alerts", "a-reset"), { ownerUid: "alice", sessionId: "s1", level: 3, reason: "EXPECTED_COST", delivered: false, mode: "live", recipientUids: [], createdAt: serverTimestamp() });
  reset.set(doc(alice, "users", "alice", "limits", "alerts"), { windowStart: serverTimestamp(), count: 1, last: "a-reset" });
  await assertFails(reset.commit());
});

test("invitations: get by id, never listed; another user cannot read the owner's data", async () => {
  await assertSucceeds(inviteBatch(as("alice"), "alice", "c00", hex(1)).commit());
  const bob = as("bob");
  await assertSucceeds(getDoc(doc(bob, "invites", hex(1)))); // with the code (its hash) only
  await assertFails(getDocs(collection(bob, "invites")));
  await assertFails(getDocs(collection(as("alice"), "invites")));
  await assertFails(getDocs(collection(bob, "users", "alice", "contacts")));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "invites", hex(1))));
});

test("invitations must be created by their owner, expire within 7 days and use a hashed id", async () => {
  const alice = as("alice");
  await assertFails(inviteBatch(alice, "alice", "c00", hex(2), Timestamp.fromMillis(Date.now() + 9 * 24 * HOUR)).commit());
  await assertFails(inviteBatch(alice, "alice", "c00", "short-guessable-id").commit());
  const bob = as("bob");
  const forged = writeBatch(bob);
  forged.set(doc(bob, "invites", hex(3)), { ownerUid: "alice", ownerName: "Alice", contactId: "c00", expiresAt: Timestamp.fromMillis(Date.now() + HOUR) });
  await assertFails(forged.commit());
});

test("contacts are capped at 20 slots (c00-c19)", async () => {
  const alice = as("alice");
  await assertSucceeds(inviteBatch(alice, "alice", "c19", hex(4)).commit());
  await env.clearFirestore();
  for (const slot of ["c20", "c99", "contact-1", "Xz81kQ2mP0aB"]) {
    await assertFails(inviteBatch(alice, "alice", slot, hex(5)).commit(), slot);
  }
});

test("accepting adds only the accepter's own uid, and only before the invitation expires", async () => {
  const valid = await seedInvite(Timestamp.fromMillis(Date.now() + 24 * HOUR));
  const bob = as("bob");
  const carol = writeBatch(bob);
  carol.set(doc(bob, "users", "alice", "contacts", "c00"), { name: "Bob", status: "accepted", contactUid: "carol", invitedAt: valid, acceptedAt: serverTimestamp() });
  carol.delete(doc(bob, "invites", hex(7)));
  await assertFails(carol.commit());
  await assertSucceeds(acceptBatch(bob, hex(7), valid).commit()); // control: valid acceptance

  await env.clearFirestore();
  const expired = await seedInvite(Timestamp.fromMillis(Date.now() - 60_000));
  await assertFails(acceptBatch(as("bob"), hex(7), expired).commit());
});
