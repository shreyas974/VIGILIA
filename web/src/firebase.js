/**
 * Firebase for the everyday app: Auth and Firestore, from the vendored SDK (no third-party script
 * hosts), on the free plan: the backend runs here (./backend.js) under the Firestore rules. On
 * Firebase Hosting the project settings come from the reserved `/__/firebase/init.json`; at
 * 127.0.0.1 the app talks to the local emulators of the demo project `demo-vigilia`, so nothing
 * reaches real Firebase services.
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
  getAuth,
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
  doc,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from "/vendor/firebase/firebase-firestore.js";

import { BackendError, backend as makeBackend } from "./backend.js";
import { timed } from "./log.js";
import { APP_CHECK_SITE_KEY, DEMO_PROJECT, LIVE_PROJECT, appCheckEnabled, backend, usesEmulators } from "./firebase-config.js";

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
export const auth = getAuth(app);
export const db = getFirestore(app);
// The emulators only at 127.0.0.1 and only for a demo- project, never for the real one.
if (usesEmulators(MODE, config)) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
}
const server = makeBackend(firestore, db, auth);

/** Run a backend operation (see ./backend.js); returns its result or throws an Error with a readable message. */
export async function call(name, data = {}) {
  try {
    return await timed(`backend.${name}`, () => server[name](data));
  } catch (error) {
    if (error instanceof BackendError) throw error;
    if (error?.code === "permission-denied") throw new Error("That isn't allowed, or you have reached today's limit. Reload the page and try again later.");
    if (error?.code === "unavailable") throw new Error("No connection. Check your internet and try again.");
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

export const account = {
  async signUp(name, email, password) {
    const { user } = await createUserWithEmailAndPassword(auth, email, password);
    await updateProfile(user, { displayName: name });
    await saveProfile(user.uid, name);
    await sendEmailVerification(user).catch(() => {});
    return user;
  },
  async signIn(email, password, remember = true) {
    await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence);
    return signInWithEmailAndPassword(auth, email, password);
  },
  resendVerification: () => sendEmailVerification(auth.currentUser),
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
  reset: (email) => sendPasswordResetEmail(auth, email),
  signOut: () => signOut(auth),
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

export async function profile(uid) {
  const found = await getDoc(doc(db, "users", uid));
  return found.exists() ? found.data() : null;
}

export async function contacts(uid) {
  const found = await getDocs(collection(db, "users", uid, "contacts"));
  return found.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export function watchContacts(uid, onChange, onError = () => {}) {
  return onSnapshot(collection(db, "users", uid, "contacts"), (snap) => onChange(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), onError);
}

/** Help requests delivered to this person by people they look out for, newest first. */
export function watchInbox(uid, onChange, onError = () => {}) {
  return onSnapshot(
    query(collection(db, "users", uid, "inbox"), orderBy("createdAt", "desc"), limit(20)),
    (snap) => onChange(snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }))),
    onError,
  );
}

export function watchGuarding(uid, onChange, onError = () => {}) {
  return onSnapshot(collection(db, "users", uid, "guarding"), (snap) => onChange(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), onError);
}

export async function recentSessions(uid, count = 3) {
  const found = await getDocs(query(collection(db, "users", uid, "sessions"), orderBy("savedAt", "desc"), limit(count)));
  return found.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function recentAlerts(uid, count = 5) {
  const found = await getDocs(query(collection(db, "alerts"), where("ownerUid", "==", uid), orderBy("createdAt", "desc"), limit(count)));
  return found.docs.map((d) => ({ id: d.id, ...d.data() }));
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
    "auth/network-request-failed": "No connection. Check your internet and try again.",
    "auth/too-many-requests": "Too many attempts. Wait a minute and try again.",
    "auth/requires-recent-login": "For your safety, sign in again and then repeat this.",
  };
  return messages[code] ?? (error?.message || "Something went wrong. Try again.");
}
