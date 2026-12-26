/**
 * VIGILIA's backend, run by the app itself against Firestore on Firebase's free plan (no Cloud
 * Functions). Every write here is checked by the Firestore security rules
 * (firebase/firestore.rules), which hold the guarantees: a modified client can do no more than
 * this code does.
 *
 * - Contacts opt in before they can receive anything (ADR-0002, property P9): `createInvite` makes
 *   a one-time code that expires after 7 days; only the invited person can accept it, and
 *   accepting uses it up. Either person can end the link with `removeContact`.
 * - `recordAlert` records an alert, at most 10 an hour. In a live session, an alert the person
 *   asked for themself ("I need help", a help reply, a confirmed emergency) is delivered to their
 *   accepted contacts' in-app inbox; alerts the engine raised on its own are
 *   recorded only (`delivered: false`). The one exception is `COUNTDOWN`: a cancellable countdown
 *   ran out, for somebody who switched `autoHelp` on in their profile beforehand (the rules look
 *   there themselves). `shareLocation` adds the position after the person approves; `dismissAlert`
 *   lets a contact mark a request as seen, which the sender is shown (`seenBy`);
 *   `withdrawAlert` lets the sender take a request back out of their contacts' apps.
 * - `saveSession` stores a session's decision records (time, level, reason, estimate) and timeline
 *   (time, kind), checked here and again by the rules; no audio, positions or free text.
 * - `saveProfile` writes the profile (name, language, the "how it works" agreement).
 * - Daily budgets per person (`LIMITS`), enforced by the rules: invitations, saved sessions and
 *   profile writes each move a counter in the same transaction, so one account cannot use up the
 *   free plan's shared write quota.
 * - `deleteMyData` removes everything stored about the caller, on both sides of every link.
 * - `cleanupExpired` withdraws the caller's invitations that expired unused.
 *
 * Every read here comes from the server and fails when it cannot be reached. Firestore's ordinary
 * reads answer from memory when offline, usually with an empty list; that would record a help
 * request for nobody, export an empty file, or delete a profile and leave the rest behind.
 *
 * What goes to contacts is written one person at a time: in a batch, one contact who marked the
 * request as seen or ended the link would stop it from reaching everybody else.
 *
 * `backend(firestore, db, auth)` takes the Firestore module so the app (vendored SDK) and the
 * emulator tests (npm SDK) run the same code.
 */

export const INVITE_DAYS = 7;
export const MAX_CONTACTS = 20;
/** The contact document ids: one slot per contact, so the rules can cap them (firestore.rules). */
export const CONTACT_SLOTS = Object.freeze(Array.from({ length: MAX_CONTACTS }, (_, i) => `c${String(i).padStart(2, "0")}`));
export const MAX_ALERTS_PER_HOUR = 10;
export const MAX_DECISIONS = 5000;
export const MAX_EVENTS = 500;
export const MAX_TRAIL = 30;
/** Reasons that mean the person asked for help themself: only these are ever delivered. */
export const DELIVERABLE = ["MANUAL_SOS", "HELP_REPLY", "HUMAN_CONFIRMED"];
/** Delivered too, but only while the person's own profile says `autoHelp: true`. */
export const COUNTDOWN = "COUNTDOWN";
export const REASONS = [
  "EXPECTED_COST",
  "MANUAL_SOS",
  "HUMAN_CONFIRMED",
  "HELP_REPLY",
  "OK_REPLY",
  "SILENCE_CAP",
  "PERSISTENCE_GATE",
  "CHECK_PENDING",
  "CHECK_COOLDOWN",
];
export const EVENT_KINDS = [
  "start", "check", "reply_ok", "reply_help", "sos", "alert", "location_approved",
  "location_declined", "emergency_confirmed", "dialler_opened", "end",
];
const DAY = 86400_000;
const HOUR = 3600_000;
/** Per person, per window; the same numbers are in firebase/firestore.rules. */
export const LIMITS = Object.freeze({
  invites: { max: 20, hours: 24, message: "That's the limit of 20 invitations a day. Try again tomorrow." },
  sessions: { max: 60, hours: 24, message: "That's the limit of 60 saved sessions a day. Try again tomorrow." },
  profile: { max: 30, hours: 24, message: "That's the limit of 30 profile changes a day. Try again tomorrow." },
});

/** An error with a code the pages and tests can tell apart, and a message people can read. */
export class BackendError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function fail(code, message) {
  throw new BackendError(code, message);
}

function text(value, field, max) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    fail("invalid-argument", `${field} must be text of at most ${max} characters.`);
  }
  return value.trim();
}

/** The invitation's document id: the SHA-256 of its code, so the code itself is never stored. */
export async function inviteId(code) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_");
}

/** The allowlisted decision records, as columns; anything else is rejected. */
export function checkDecisions(decisions) {
  if (!Array.isArray(decisions) || decisions.length > MAX_DECISIONS) {
    fail("invalid-argument", `decisions must be a list of at most ${MAX_DECISIONS}.`);
  }
  const columns = { time_s: [], level: [], reason: [], p: [] };
  decisions.forEach((d, i) => {
    const keys = Object.keys(d ?? {}).sort().join(",");
    if (keys !== "level,p,reason,time_s") fail("invalid-argument", `decision ${i} has other fields.`);
    const ok = Number.isFinite(d.time_s) && d.time_s >= 0 && d.time_s <= 86400
      && Number.isInteger(d.level) && d.level >= 0 && d.level <= 4
      && REASONS.includes(d.reason)
      && Number.isFinite(d.p) && d.p >= 0 && d.p <= 1;
    if (!ok) fail("invalid-argument", `decision ${i} is out of range.`);
    for (const key of Object.keys(columns)) columns[key].push(d[key]);
  });
  return columns;
}

/** The session timeline as columns: what happened and when, from a fixed list of kinds. */
export function checkEvents(events = []) {
  if (!Array.isArray(events) || events.length > MAX_EVENTS) fail("invalid-argument", `events must be a list of at most ${MAX_EVENTS}.`);
  const columns = { time_s: [], kind: [] };
  events.forEach((e, i) => {
    const keys = Object.keys(e ?? {}).sort().join(",");
    if (keys !== "kind,time_s" || !EVENT_KINDS.includes(e.kind) || !Number.isFinite(e.time_s) || e.time_s < 0 || e.time_s > 86400) {
      fail("invalid-argument", `event ${i} is not allowed.`);
    }
    columns.time_s.push(e.time_s);
    columns.kind.push(e.kind);
  });
  return columns;
}

/** Stored columns back to rows: `{time_s: [1, 2], kind: ["a", "b"]}` → `[{time_s: 1, kind: "a"}, …]`. */
export function rows(columns) {
  if (!columns) return [];
  if (Array.isArray(columns)) return columns; // records saved before the columns
  const keys = Object.keys(columns);
  return (columns[keys[0]] ?? []).map((_, i) => Object.fromEntries(keys.map((k) => [k, columns[k][i]])));
}

export function backend(firestore, db, auth) {
  const {
    Timestamp, arrayUnion, collection, deleteDoc, deleteField, doc, getDocFromServer: getDoc, getDocsFromServer: getDocs, query,
    runTransaction, serverTimestamp, setDoc, updateDoc, where, writeBatch,
  } = firestore;
  const me = () => auth.currentUser?.uid ?? fail("unauthenticated", "Sign in first.");

  /** Move a daily counter inside a transaction, before its write (reads come first). */
  async function count(tx, uid, kind, id) {
    const { max, hours, message } = LIMITS[kind];
    const ref = doc(db, "users", uid, "limits", kind);
    const current = await tx.get(ref);
    const fresh = !current.exists() || current.get("windowStart").toMillis() + hours * HOUR <= Date.now();
    if (!fresh && current.get("count") >= max) fail("resource-exhausted", message);
    return () =>
      tx.set(ref, {
        windowStart: fresh ? serverTimestamp() : current.get("windowStart"),
        count: fresh ? 1 : current.get("count") + 1,
        at: serverTimestamp(),
        last: id,
      });
  }

  async function invitation(code) {
    const ref = doc(db, "invites", await inviteId(text(code, "code", 100)));
    return { ref, snap: await getDoc(ref) };
  }

  /** Run batches of deletes, at most 400 writes each. */
  async function deleteAll(refs, last = []) {
    for (let i = 0; i < refs.length; i += 400) {
      const batch = writeBatch(db);
      for (const ref of refs.slice(i, i + 400)) batch.delete(ref);
      await batch.commit();
    }
    if (!last.length) return;
    const batch = writeBatch(db);
    for (const ref of last) batch.delete(ref);
    await batch.commit();
  }

  /** Write to each person separately; how many of the writes were accepted. */
  async function toEach(uids, write) {
    const results = await Promise.allSettled(uids.map(write));
    return results.filter((r) => r.status === "fulfilled").length;
  }

  /** The caller's name for a help request. A name that cannot be read never holds the request up. */
  async function senderName(uid) {
    const profile = await getDoc(doc(db, "users", uid)).catch(() => null);
    return (profile?.get("displayName") || auth.currentUser?.displayName || "A VIGILIA user").slice(0, 60);
  }

  return {
    async createInvite({ name } = {}) {
      const uid = me();
      name = text(name, "name", 60);
      const contacts = collection(db, "users", uid, "contacts");
      // Contacts live in MAX_CONTACTS fixed slots (c00-c19), so the rules can enforce the cap.
      const taken = new Set((await getDocs(contacts)).docs.map((d) => d.id));
      const slot = CONTACT_SLOTS.find((s) => !taken.has(s));
      if (taken.size >= MAX_CONTACTS || !slot) fail("resource-exhausted", `At most ${MAX_CONTACTS} contacts.`);
      const code = newCode();
      const id = await inviteId(code);
      const profile = await getDoc(doc(db, "users", uid));
      const contact = doc(contacts, slot);
      const expiresAt = Timestamp.fromMillis(Date.now() + INVITE_DAYS * DAY);
      await runTransaction(db, async (tx) => {
        if ((await tx.get(contact)).exists()) fail("aborted", "Another invitation was being made at the same time. Try again.");
        const counted = await count(tx, uid, "invites", contact.id);
        tx.set(contact, { name, status: "invited", contactUid: null, invitedAt: serverTimestamp(), expiresAt, inviteId: id });
        tx.set(doc(db, "invites", id), {
          ownerUid: uid,
          ownerName: (profile.get("displayName") || "A VIGILIA user").slice(0, 60),
          contactId: contact.id,
          expiresAt,
        });
        counted();
      });
      return { contactId: contact.id, code, expiresAt: expiresAt.toDate().toISOString() };
    },

    /** Who sent an invitation, so the page can ask "X invited you" before anyone accepts. */
    async peekInvite({ code } = {}) {
      me();
      const { snap } = await invitation(code);
      if (!snap.exists()) fail("not-found", "This invitation is not valid or was already used.");
      if (snap.get("expiresAt").toMillis() < Date.now()) fail("deadline-exceeded", "This invitation has expired. Ask for a new one.");
      return { ownerName: snap.get("ownerName"), expiresAt: snap.get("expiresAt").toDate().toISOString() };
    },

    async acceptInvite({ code } = {}) {
      const uid = me();
      const ref = doc(db, "invites", await inviteId(text(code, "code", 100)));
      return runTransaction(db, async (tx) => {
        const invite = await tx.get(ref);
        if (!invite.exists()) fail("not-found", "This code is not valid or was already used.");
        const { ownerUid, ownerName, contactId, expiresAt } = invite.data();
        if (expiresAt.toMillis() < Date.now()) fail("deadline-exceeded", "This code has expired. Ask for a new one.");
        if (ownerUid === uid) fail("failed-precondition", "You cannot accept your own invitation.");
        tx.update(doc(db, "users", ownerUid, "contacts", contactId), {
          status: "accepted",
          contactUid: uid,
          acceptedAt: serverTimestamp(),
          expiresAt: deleteField(),
          inviteId: deleteField(),
        });
        tx.set(doc(db, "users", uid, "guarding", ownerUid), { ownerName, contactId, since: serverTimestamp() });
        tx.delete(ref);
        return { ownerName };
      });
    },

    /** Decline an invitation: it is used up and the inviter sees the contact disappear. */
    async declineInvite({ code } = {}) {
      const uid = me();
      const { ref, snap } = await invitation(code);
      if (!snap.exists()) fail("not-found", "This invitation is not valid or was already used.");
      if (snap.get("ownerUid") === uid) fail("failed-precondition", "This is your own invitation.");
      const batch = writeBatch(db);
      batch.delete(ref);
      batch.delete(doc(db, "users", snap.get("ownerUid"), "contacts", snap.get("contactId")));
      await batch.commit();
      return { declined: true };
    },

    /** End a link: the owner removes a contact, or a contact leaves someone else's list. */
    async removeContact({ ownerUid, contactId } = {}) {
      const uid = me();
      contactId = text(contactId, "contactId", 40);
      const owner = ownerUid ?? uid;
      const batch = writeBatch(db);
      if (owner === uid) {
        const contact = await getDoc(doc(db, "users", uid, "contacts", contactId));
        if (!contact.exists()) fail("not-found", "No such contact.");
        batch.delete(contact.ref);
        if (contact.get("contactUid")) batch.delete(doc(db, "users", contact.get("contactUid"), "guarding", uid));
        if (contact.get("inviteId")) batch.delete(doc(db, "invites", contact.get("inviteId")));
      } else {
        batch.delete(doc(db, "users", owner, "contacts", contactId));
        batch.delete(doc(db, "users", uid, "guarding", owner));
      }
      try {
        await batch.commit();
      } catch (error) {
        if (error.code === "permission-denied") fail("permission-denied", "Only the two people involved can end this link.");
        throw error;
      }
      return { removed: true };
    },

    /**
     * Record an alert. In a live session, an alert the person asked for themself (DELIVERABLE
     * reasons) is also delivered to every accepted contact's in-app inbox; anything the engine
     * raised on its own is recorded only.
     */
    async recordAlert({ level, reason, sessionId, live = false } = {}) {
      const uid = me();
      if (!Number.isInteger(level) || level < 2 || level > 4) fail("invalid-argument", "level must be 2, 3 or 4.");
      reason = text(reason, "reason", 40);
      if (!REASONS.includes(reason) && reason !== COUNTDOWN) fail("invalid-argument", "Unknown reason.");
      sessionId = text(sessionId, "sessionId", 64);
      const deliver = live === true && (DELIVERABLE.includes(reason) || reason === COUNTDOWN);
      if (reason === COUNTDOWN && (!deliver || (await getDoc(doc(db, "users", uid))).get("autoHelp") !== true)) {
        fail("permission-denied", "Automatic help requests are not switched on.");
      }
      // P9: only contacts who accepted (which only they can set) ever receive anything.
      const [accepted, fromName] = await Promise.all([
        getDocs(query(collection(db, "users", uid, "contacts"), where("status", "==", "accepted"))),
        deliver ? senderName(uid) : "",
      ]);
      const recipientUids = deliver ? [...new Set(accepted.docs.map((d) => d.get("contactUid")).filter(Boolean))].slice(0, MAX_CONTACTS) : [];
      const limit = doc(db, "users", uid, "limits", "alerts");
      const alert = doc(collection(db, "alerts"));
      await runTransaction(db, async (tx) => {
        const current = await tx.get(limit);
        const fresh = !current.exists() || current.get("windowStart").toMillis() + HOUR <= Date.now();
        if (!fresh && current.get("count") >= MAX_ALERTS_PER_HOUR) {
          fail("resource-exhausted", "Too many alerts in the last hour. Call 112 if you need help now.");
        }
        tx.set(limit, fresh
          ? { windowStart: serverTimestamp(), count: 1, last: alert.id }
          : { windowStart: current.get("windowStart"), count: current.get("count") + 1, last: alert.id });
        tx.set(alert, {
          ownerUid: uid,
          sessionId,
          level,
          reason,
          delivered: deliver && recipientUids.length > 0,
          mode: live === true ? "live" : "pilot",
          recipientUids,
          createdAt: serverTimestamp(),
        });
      });
      // Delivery: one inbox entry per accepted contact. A contact who ended the link meanwhile is
      // refused by the rules; the others still get it.
      const delivered = await toEach(recipientUids, (rid) =>
        setDoc(doc(db, "users", rid, "inbox", alert.id), {
          fromUid: uid, fromName, level, reason, sessionId, createdAt: serverTimestamp(), location: null, locationAt: null, locationTrail: [],
        }));
      return {
        alertId: alert.id,
        recipients: deliver ? recipientUids.length : accepted.size,
        delivered: delivered > 0,
        deliveredTo: delivered,
        note: deliver ? "delivered in your contacts' VIGILIA app (no SMS or push)" : "recorded, not delivered",
      };
    },

    /** After the person approves sharing, add their position (and bounded moving trail) to a delivered alert. */
    async shareLocation({ alertId, lat, lon, accuracy, trail } = {}) {
      const uid = me();
      alertId = text(alertId, "alertId", 64);
      const ok = Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lon) && Math.abs(lon) <= 180 && Number.isFinite(accuracy) && accuracy >= 0 && accuracy <= 100000;
      if (!ok) fail("invalid-argument", "That position is not valid.");
      const alert = await getDoc(doc(db, "alerts", alertId));
      if (!alert.exists() || alert.get("ownerUid") !== uid) fail("not-found", "No such alert.");
      const recipients = alert.get("delivered") ? alert.get("recipientUids") ?? [] : [];
      if (!recipients.length) fail("failed-precondition", "This alert was not delivered to anyone, so there is nobody to share with.");
      const location = { lat, lon, accuracy: Math.round(accuracy) };
      const cleanTrail = Array.isArray(trail)
        ? trail
            .filter((p) => p && Number.isFinite(p.lat) && Math.abs(p.lat) <= 90 && Number.isFinite(p.lon) && Math.abs(p.lon) <= 180 && Number.isFinite(p.accuracy) && p.accuracy >= 0 && p.accuracy <= 100000)
            .slice(-MAX_TRAIL)
            .map((p) => ({ lat: p.lat, lon: p.lon, accuracy: Math.round(p.accuracy), at: Number.isFinite(p.at) ? Math.round(p.at) : Date.now() }))
        : [{ ...location, at: Date.now() }];
      // Refused for a contact who marked the request as seen or ended the link; not for the others.
      const shared = await toEach(recipients, (rid) =>
        updateDoc(doc(db, "users", rid, "inbox", alertId), { location, locationAt: serverTimestamp(), locationTrail: cleanTrail }));
      return { shared, trailLength: cleanTrail.length };
    },

    /** Stop sharing location on a delivered alert (clears position and trail from contacts' inboxes). */
    async stopSharingLocation({ alertId } = {}) {
      const uid = me();
      alertId = text(alertId, "alertId", 64);
      const alert = await getDoc(doc(db, "alerts", alertId));
      if (!alert.exists() || alert.get("ownerUid") !== uid) fail("not-found", "No such alert.");
      const recipients = alert.get("delivered") ? alert.get("recipientUids") ?? [] : [];
      const cleared = await toEach(recipients, (rid) =>
        updateDoc(doc(db, "users", rid, "inbox", alertId), { location: null, locationAt: null, locationTrail: [] }));
      return { cleared };
    },

    /** A contact marks a help request as seen (removes it from their inbox). */
    async dismissAlert({ alertId } = {}) {
      const uid = me();
      alertId = text(alertId, "alertId", 64);
      // The sender learns that it was seen; not possible when they deleted the request meanwhile.
      await updateDoc(doc(db, "alerts", alertId), { seenBy: arrayUnion(uid) }).catch(() => {});
      await deleteDoc(doc(db, "users", uid, "inbox", alertId));
      return { dismissed: true };
    },

    /** The sender takes a request back: it leaves every contact's inbox, with the position in it. */
    async withdrawAlert({ alertId } = {}) {
      const uid = me();
      alertId = text(alertId, "alertId", 64);
      const alert = await getDoc(doc(db, "alerts", alertId));
      if (!alert.exists() || alert.get("ownerUid") !== uid) fail("not-found", "No such alert.");
      const recipients = alert.get("delivered") ? alert.get("recipientUids") ?? [] : [];
      // Removing an entry that a contact already marked as seen is refused, and is what we want anyway.
      return { withdrawn: await toEach(recipients, (rid) => deleteDoc(doc(db, "users", rid, "inbox", alertId))) };
    },

    /** A contact clears all help requests in their own inbox. */
    async dismissAllAlerts() {
      const uid = me();
      const snap = await getDocs(collection(db, "users", uid, "inbox"));
      if (!snap.size) return { dismissed: 0 };
      await Promise.allSettled(snap.docs.map((d) => updateDoc(doc(db, "alerts", d.id), { seenBy: arrayUnion(uid) })));
      await deleteAll(snap.docs.map((d) => d.ref));
      return { dismissed: snap.size };
    },

    /** Export everything stored about the caller (read-only; 0 Firestore writes). */
    async exportMyData() {
      const uid = me();
      const plain = (value) => {
        if (value == null) return value;
        if (typeof value?.toDate === "function") return value.toDate().toISOString();
        if (Array.isArray(value)) return value.map(plain);
        if (typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]));
        return value;
      };
      const mine = (name) => getDocs(collection(db, "users", uid, name));
      const [profileSnap, contacts, guarding, sessions, inbox, alerts] = await Promise.all([
        getDoc(doc(db, "users", uid)),
        mine("contacts"),
        mine("guarding"),
        mine("sessions"),
        mine("inbox"),
        getDocs(query(collection(db, "alerts"), where("ownerUid", "==", uid))),
      ]);
      const mapDocs = (snap) => snap.docs.map((d) => ({ id: d.id, ...plain(d.data()) }));
      return {
        schema: "vigilia-export-v1",
        exportedAt: new Date().toISOString(),
        profile: profileSnap.exists() ? plain(profileSnap.data()) : null,
        contacts: mapDocs(contacts),
        guarding: mapDocs(guarding),
        sessions: mapDocs(sessions),
        alerts: mapDocs(alerts),
        inbox: mapDocs(inbox),
      };
    },

    async saveSession({ sessionId, decisions, events, monitoringShare, demo, startedAt } = {}) {
      const uid = me();
      sessionId = text(sessionId, "sessionId", 64);
      if (!/^[A-Za-z0-9_-]+$/.test(sessionId)) fail("invalid-argument", "Bad session id.");
      const d = checkDecisions(decisions);
      const e = checkEvents(events);
      if (!Number.isFinite(monitoringShare) || monitoringShare < 0 || monitoringShare > 1) fail("invalid-argument", "monitoringShare must be 0-1.");
      const started = startedAt ? new Date(startedAt) : null;
      if (started !== null && (Number.isNaN(started.getTime()) || Math.abs(Date.now() - started.getTime()) > 2 * DAY)) {
        fail("invalid-argument", "startedAt must be a recent time.");
      }
      await runTransaction(db, async (tx) => {
        const counted = await count(tx, uid, "sessions", sessionId);
        tx.set(doc(db, "users", uid, "sessions", sessionId), {
          decisions: d,
          events: e,
          demo: demo === true,
          monitoringShare,
          highestLevel: d.level.reduce((m, level) => Math.max(m, level), 0),
          checks: e.kind.filter((k) => k === "check").length,
          seconds: d.time_s.at(-1) ?? 0,
          ...(started ? { startedAt: Timestamp.fromDate(started) } : {}),
          savedAt: serverTimestamp(),
        });
        counted();
      });
      return { stored: d.time_s.length, events: e.time_s.length };
    },

    /** Write the profile: name, language and any of `extra` the rules allow (the agreement made at setup). */
    async saveProfile({ displayName, language = "en", extra = {} } = {}) {
      const uid = me();
      displayName = text(displayName, "name", 60);
      if (!["en", "kn"].includes(language)) fail("invalid-argument", "language must be en or kn.");
      await runTransaction(db, async (tx) => {
        const counted = await count(tx, uid, "profile", uid);
        tx.set(doc(db, "users", uid), { displayName, language, ...extra, updatedAt: serverTimestamp() }, { merge: true });
        counted();
      });
      return { saved: true };
    },

    /** Remove everything stored about the caller, on both sides of every trusted-contact link. */
    async deleteMyData() {
      const uid = me();
      const mine = (name) => getDocs(collection(db, "users", uid, name));
      const [contacts, guarding, sessions, limits, inbox, alerts] = await Promise.all([
        mine("contacts"), mine("guarding"), mine("sessions"), mine("limits"), mine("inbox"),
        getDocs(query(collection(db, "alerts"), where("ownerUid", "==", uid))),
      ]);
      // The other side of each link first; one that is already gone does not stop the rest.
      await Promise.allSettled([
        ...contacts.docs.flatMap((c) => [
          ...(c.get("contactUid") ? [deleteAll([doc(db, "users", c.get("contactUid"), "guarding", uid)])] : []),
          ...(c.get("inviteId") ? [deleteAll([doc(db, "invites", c.get("inviteId"))])] : []),
        ]),
        ...guarding.docs.map((g) => deleteAll([doc(db, "users", g.id, "contacts", g.get("contactId"))])),
        // Help requests I sent that are still in contacts' inboxes.
        ...alerts.docs.flatMap((a) => (a.get("recipientUids") ?? []).map((rid) => deleteAll([doc(db, "users", rid, "inbox", a.id)]))),
      ]);
      await deleteAll(
        [...contacts.docs, ...guarding.docs, ...sessions.docs, ...inbox.docs, ...alerts.docs].map((d) => d.ref),
        [...limits.docs.map((d) => d.ref), doc(db, "users", uid)],
      );
      return { deleted: true };
    },

    /** Withdraw the caller's invitations that expired unused. */
    async cleanupExpired() {
      const uid = me();
      const pending = await getDocs(query(collection(db, "users", uid, "contacts"), where("status", "==", "invited")));
      const expired = pending.docs.filter((c) => c.get("expiresAt")?.toMillis() < Date.now());
      if (!expired.length) return { removed: 0 };
      await deleteAll(expired.flatMap((c) => [c.ref, ...(c.get("inviteId") ? [doc(db, "invites", c.get("inviteId"))] : [])]));
      return { removed: expired.length };
    },
  };
}
