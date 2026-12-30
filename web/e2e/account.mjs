// A throwaway account on the Firebase emulators (demo-vigilia only), with trusted contacts and, if asked
// for, one open help request. Never talks to the real project: both addresses are this computer.

import { emulatorPorts } from "../src/firebase-config.js";

let AUTH, DOCS;
/** The emulators that serve the pages at `base` (5050 for the app, 5150 for a test run). */
export function practiceOn(base) {
  const ports = emulatorPorts(new URL(base).port);
  AUTH = `http://127.0.0.1:${ports.auth}/identitytoolkit.googleapis.com/v1`;
  DOCS = `http://127.0.0.1:${ports.firestore}/v1/projects/demo-vigilia/databases/(default)/documents`;
}
practiceOn("http://127.0.0.1:5050");
const OWNER = { "content-type": "application/json", authorization: "Bearer owner" };
const NAMES = ["Meera Rao", "Imran Khan", "Divya S", "Kiran N", "Leela T", "Ravi P", "Sana B", "Tara J"];
let made = 0;

const value = (v) => (typeof v === "string" ? { stringValue: v } : typeof v === "boolean" ? { booleanValue: v } : v instanceof Date ? { timestampValue: v.toISOString() } : { integerValue: String(v) });
async function put(path, fields) {
  const reply = await fetch(`${DOCS}/${path}`, { method: "PATCH", headers: OWNER, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, value(v)])) }) });
  if (!reply.ok) throw new Error(`practice data ${path}: ${reply.status}`);
}

export async function practiceAccount({ contacts = 0, request = false } = {}) {
  const email = `scene.${Date.now()}.${(made += 1)}@example.test`, password = "emulator-only-1234", displayName = "Asha Practice";
  const reply = await fetch(`${AUTH}/accounts:signUp?key=fake`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password, displayName, returnSecureToken: true }) });
  if (!reply.ok) throw new Error("the practice copy is not running (firebase --project demo-vigilia emulators:start)");
  const { localId: uid } = await reply.json();
  await fetch(`${AUTH}/projects/demo-vigilia/accounts:update`, { method: "POST", headers: OWNER, body: JSON.stringify({ localId: uid, emailVerified: true, displayName }) });
  await put(`users/${uid}`, { displayName, language: "en", demoAcknowledged: true, updatedAt: new Date() });
  for (let i = 0; i < contacts; i += 1) await put(`users/${uid}/contacts/c${i}`, { name: NAMES[i], email: `c${i}@example.test`, status: i < Math.max(1, contacts - 1) ? "accepted" : "invited", relation: "Friend", createdAt: new Date() });
  if (request) await put(`users/${uid}/inbox/a1`, { fromName: NAMES[0], fromUid: "someone", status: "open", kind: "help", createdAt: new Date() });
  return { email, password, uid };
}
