/**
 * Firebase for the everyday app: Auth and Firestore, from the vendored SDK (no third-party script
 * hosts), on the free plan: the backend runs here (./backend.js) under the Firestore rules. On
 * Firebase Hosting the project settings come from the reserved `/__/firebase/init.json`; at
 * 127.0.0.1 the app talks to the local emulators of the demo project `demo-vigilia`, so nothing
 * reaches real Firebase services.
 *
 * Everything here tells ./connection.js whether the server answered. Reads that decide something
 * come from the server and fail when offline; Firestore's ordinary reads would answer from memory
 * with an empty list, which pages would show as "none".
 */

import { initializeApp } from "/vendor/firebase/firebase-app.js";
import {
  EmailAuthProvider,
  applyActionCode,
  checkActionCode,
  confirmPasswordReset,
  verifyPasswordResetCode,
  browserLocalPersistence,
  browserSessionPersistence,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  deleteUser,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from "/vendor/firebase/firebase-auth.js";
import * as firestore from "/vendor/firebase/firebase-firestore.js";
import {
  collection,
  connectFirestoreEmulator,
  disableNetwork,
  doc,
  enableNetwork,
  getDocFromServer,
  getDocsFromServer,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from "/vendor/firebase/firebase-firestore.js";

import { BackendError, backend as makeBackend } from "./backend.js";
import { askAgain, connection, heartbeat, isKnown, watchBrowser } from "./connection.js";
import { timed } from "./log.js";
import { APP_CHECK_SITE_KEY, DEMO_PROJECT, LIVE_PROJECT, appCheckEnabled, backend, emulatorPorts, usesEmulators } from "./firebase-config.js";

const MODE = backend();
/** True when talking to the local emulators (no real email, no real data). */
export const LOCAL = MODE === "emulator";

async function settings() {
  if (MODE === "emulator") return DEMO_PROJECT;
  if (MODE === "live-local" || MODE === "live") return LIVE_PROJECT;
  const response = await fetch("/__/firebase/init.json", { credentials: "same-origin" });
  if (!response.ok) throw new Error("This copy of VIGILIA is not connected to a Firebase project.");
  return response.json();
}

const config = await settings();
const app = initializeApp(config);
// App Check before Auth and Firestore make their first requests (production hosts only).
if (appCheckEnabled(MODE)) {
  const { initializeAppCheck, ReCaptchaEnterpriseProvider } = await import("/vendor/firebase/firebase-app-check.js");
  initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(APP_CHECK_SITE_KEY), isTokenAutoRefreshEnabled: true });
}
export { app as firebaseApp };
// The same storage and order as getAuth(), so people stay signed in, but without its pop-up helper:
// that loads a Google script the pages' security policy blocks, and VIGILIA signs in by email only.
export const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence] });
export const db = getFirestore(app);
// The emulators only at 127.0.0.1 and only for a demo- project, never for the real one.
if (usesEmulators(MODE, config)) {
  const ports = emulatorPorts(location.port);
  connectAuthEmulator(auth, `http://127.0.0.1:${ports.auth}`, { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", ports.firestore);
}
const server = makeBackend(firestore, db, auth);

// A page that is left stays in the browser's memory for the Back button, with its connection open.
// Browsers allow only six of those to the practice database: a few pages later, the next page would
// wait for one and report "No connection". So let go when leaving, and connect again on coming back.
addEventListener("pagehide", ({ persisted }) => persisted && disableNetwork(db));
addEventListener("pageshow", ({ persisted }) => persisted && enableNetwork(db));

watchBrowser();
// One failed call does not end the live updates, so nothing would ever say "back online": ask.
askAgain(async () => auth.currentUser && fromServer(() => getDocFromServer(doc(db, "users", auth.currentUser.uid))));

const NO_CONNECTION = "No connection. Check your internet and try again.";
const GIVE_UP_MS = 15_000;
/**
 * Offline, Firestore keeps a write waiting without an answer. These may be given up on and pressed
 * again: doing them twice changes nothing. A help request or a location never is: it may still
 * arrive later, and "failed" would be untrue.
 */
const REPEATABLE = new Set(["dismissAlert", "dismissAllAlerts", "removeContact", "declineInvite"]);

function within(ms, work) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error("No answer in time."), { code: "unavailable" })), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** No answer from the server, unlike a refusal by VIGILIA's own code (an invitation can be too old as well). */
const unreachable = (error) => !(error instanceof BackendError) && ["unavailable", "deadline-exceeded"].includes(error?.code);

/** Run a request and report whether the server answered (a refusal is an answer too). */
async function fromServer(ask) {
  try {
    const answer = await ask();
    connection.server(true);
    return answer;
  } catch (error) {
    if (unreachable(error)) connection.server(false);
    else if (error?.code === "permission-denied") connection.server(true);
    throw error;
  }
}

/** Make Firestore try again now instead of waiting out its pause between attempts. */
export async function reconnect() {
  await disableNetwork(db);
  await enableNetwork(db);
}

/** Run a backend operation (see ./backend.js); returns its result or throws an Error with a readable message. */
export async function call(name, data = {}) {
  try {
    return await fromServer(() => {
      const work = timed(`backend.${name}`, () => server[name](data));
      return REPEATABLE.has(name) ? within(GIVE_UP_MS, work) : work;
    });
  } catch (error) {
    if (error instanceof BackendError) throw error;
    if (error?.code === "permission-denied") throw new Error("That isn't allowed, or you have reached today's limit. Reload the page and try again later.");
    if (unreachable(error)) throw new Error(NO_CONNECTION);
    if (error?.code === "resource-exhausted") throw new Error("VIGILIA has used up its free limit for today, so nothing can be sent or saved. If you need help, call 112.");
    throw new Error(error?.message || "Something went wrong. Try again.");
  }
}

/** Resolves with the signed-in user (or null) once Firebase knows. */
export const firstUser = new Promise((resolve) => {
  const stop = onAuthStateChanged(auth, (user) => {
    stop();
    resolve(user);
  });
});

const NOT_LISTED = ["auth/unauthorized-continue-uri", "auth/invalid-continue-uri"];
/**
 * Send an email whose link leads back to `path` on this site. The project only allows addresses
 * on its list of authorized domains; from any other, the email still goes, without the way back.
 */
async function emailWithReturn(send, path) {
  try {
    await send({ url: location.origin + path });
  } catch (error) {
    if (!NOT_LISTED.includes(error?.code)) throw error;
    await send();
  }
}
const sendVerification = (user) => emailWithReturn((back) => sendEmailVerification(user, back), "/setup");

export const account = {
  /** Whether the verification email went out at sign-up; the "Check your inbox" page says so if not. */
  emailSent: true,
  async signUp(name, email, password) {
    const { user } = await createUserWithEmailAndPassword(auth, email, password);
    // The account exists from here on, so a name that could not be saved must not look like a
    // failed sign-up: setup saves it again.
    await updateProfile(user, { displayName: name }).catch(() => {});
    await within(GIVE_UP_MS, saveProfile(user.uid, name)).catch(() => {});
    account.emailSent = await sendVerification(user).then(() => true, () => false);
    return user;
  },
  async signIn(email, password, remember = true) {
    await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence);
    return signInWithEmailAndPassword(auth, email, password);
  },
  resendVerification: () => sendVerification(auth.currentUser),
  /** Whether the signed-in person has verified their email. */
  async verified() {
    if (!auth.currentUser) return false;
    await reload(auth.currentUser);
    return auth.currentUser.emailVerified;
  },
  /** Ask for the password again before something irreversible. */
  async confirmIdentity(password) {
    const user = auth.currentUser;
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
  },
  reset: (email) => emailWithReturn((back) => sendPasswordResetEmail(auth, email, back), "/login"),
  /** Another tab can hold the browser's storage, and then the sign-in stays: that must not look like signed out. */
  signOut: () =>
    signOut(auth).catch(() => {
      throw new Error("You are still signed in. Close your other VIGILIA tabs and try again.");
    }),
  async deleteEverything() {
    await call("deleteMyData");
    await deleteUser(auth.currentUser);
  },
};

/** Email links (verify, reset password, undo an email change), handled on VIGILIA's own page. */
export const emailLinks = {
  verify: (code) => applyActionCode(auth, code),
  check: (code) => checkActionCode(auth, code),
  resetEmailFor: (code) => verifyPasswordResetCode(auth, code),
  setPassword: (code, password) => confirmPasswordReset(auth, code, password),
};

/** Write the profile through the backend (counted against the daily budget). `uid` must be the signed-in user. */
export function saveProfile(uid, displayName, { language: lang, ...extra } = {}) {
  if (uid !== auth.currentUser?.uid) return Promise.reject(new Error("Sign in first."));
  const chosen = lang ?? (document.documentElement.lang === "kn" ? "kn" : "en"); // the language on screen
  return call("saveProfile", { displayName: String(displayName ?? "").slice(0, 60) || "Friend", language: chosen, extra });
}

const row = (d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) });
const rowsOf = async (source) => (await fromServer(() => getDocsFromServer(source))).docs.map(row);

/** The person's profile, or null if they have none. Fails when the server cannot be reached. */
export async function profile(uid) {
  const found = await fromServer(() => getDocFromServer(doc(db, "users", uid)));
  return found.exists() ? found.data() : null;
}

export const contacts = (uid) => rowsOf(collection(db, "users", uid, "contacts"));

/**
 * Follow a list. `onChange(list, { known })` runs when the list changes; `known` is false while the
 * server has not been heard from, when an empty list means "not known" and never "none".
 * `onBeat(ok)` hears whether the list is still in step with the server.
 */
function follow(source, onChange, onError, onBeat = () => {}) {
  let synced = false; // in step with the server at least once
  let known = null;
  return onSnapshot(source, { includeMetadataChanges: true }, (snap) => {
    const beat = heartbeat(snap.metadata, snap.empty, synced);
    if (beat !== null) onBeat(beat);
    if (!snap.metadata.fromCache) synced = true;
    const nowKnown = synced || isKnown(snap.metadata, snap.empty);
    if (nowKnown === known && !snap.docChanges().length) return; // only the connection changed
    known = nowKnown;
    onChange(snap.docs.map(row), { known });
  }, onError);
}

export const watchContacts = (uid, onChange, onError = () => {}) => follow(collection(db, "users", uid, "contacts"), onChange, onError);

export const watchGuarding = (uid, onChange, onError = () => {}) => follow(collection(db, "users", uid, "guarding"), onChange, onError);

let live = false; // whether help requests from others arrive here right now
/**
 * Help requests delivered to this person by people they look out for, newest first. Runs on every
 * signed-in page, so it is also what tells whether the connection is alive. Nothing is reported
 * until the server has answered; otherwise every old request would look new when it does.
 */
export function watchInbox(uid, onChange, onError = () => {}) {
  const newest = query(collection(db, "users", uid, "inbox"), orderBy("createdAt", "desc"), limit(20));
  return follow(newest, (list, { known }) => known && onChange(list), (error) => {
    live = false; // the server ended it, and it does not start again by itself
    onError(error);
  }, (beat) => {
    live = beat;
    connection.server(beat);
  });
}

export const recentSessions = (uid, count = 3) =>
  rowsOf(query(collection(db, "users", uid, "sessions"), orderBy("savedAt", "desc"), limit(count)));

export const recentAlerts = (uid, count = 5) =>
  rowsOf(query(collection(db, "alerts"), where("ownerUid", "==", uid), orderBy("createdAt", "desc"), limit(count)));

/** How many contacts have marked a help request as seen; returns the function that stops looking. */
export const watchSeen = (alertId, onChange) =>
  onSnapshot(doc(db, "alerts", alertId), (snap) => onChange((snap.get("seenBy") ?? []).length), () => {});

/** Test the parts VIGILIA needs, for Settings: the sign-in service, the database and live updates. */
export async function checkConnection() {
  const user = auth.currentUser;
  const test = async (work) => {
    const start = performance.now();
    try {
      await within(10_000, work());
      return { ok: true, ms: Math.max(1, Math.round(performance.now() - start)) };
    } catch {
      return { ok: false, ms: null };
    }
  };
  const [signIn, database] = await Promise.all([
    test(() => reload(user)),
    test(() => fromServer(() => getDocFromServer(doc(db, "users", user.uid)))),
  ]);
  return { signIn, database, live: { ok: live && database.ok, ms: null } }; // they share one connection
}

/** Readable messages for the Auth errors people actually meet. */
export function authMessage(error) {
  const code = error?.code ?? "";
  const messages = {
    "auth/invalid-credential": "That email and password do not match. Try again or reset your password.",
    "auth/wrong-password": "That email and password do not match. Try again or reset your password.",
    "auth/user-not-found": "No account uses that email. Create one below.",
    "auth/email-already-in-use": "An account already uses that email. Sign in instead.",
    "auth/weak-password": "Use a password of at least 8 characters.",
    "auth/invalid-email": "That does not look like an email address.",
    "auth/network-request-failed": NO_CONNECTION,
    "auth/too-many-requests": "Too many attempts. Wait a minute and try again.",
    "auth/requires-recent-login": "For your safety, sign in again and then repeat this.",
  };
  return messages[code] ?? (error?.message || "Something went wrong. Try again.");
}
