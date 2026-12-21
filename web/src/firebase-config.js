/**
 * Which Firebase backend this copy of VIGILIA talks to.
 *
 * - http://127.0.0.1 (any port): the local emulators of the demo project `demo-vigilia`, which
 *   never reach real services (used by the tests). Verification emails are not sent; the
 *   "Check your inbox" page offers a local one-click verify instead.
 * - http://localhost (any port): the real project `vigilia-skit-2026`, so real verification and
 *   password-reset emails are sent (Firebase authorises `localhost` by default).
 * - The project's own Hosting sites (vigilia-skit-2026.web.app, .firebaseapp.com): the real
 *   project, with the settings below, so pages start without fetching them first.
 * - Vercel (*.vercel.app): the same real project; Vercel serves the files, Firebase stays the backend.
 * - Any other Firebase Hosting site: the project it is deployed to, from the reserved
 *   /__/firebase/init.json.
 *
 * These values identify the web app; they are not secrets. Access is controlled by the Firestore
 * rules and the Auth settings of the project.
 */

export const LIVE_PROJECT = Object.freeze({
  apiKey: "AIzaSyAXhJJl7RdnXhqmoZmI_FpWIkhs71NFDKw",
  authDomain: "vigilia-skit-2026.firebaseapp.com",
  projectId: "vigilia-skit-2026",
  storageBucket: "vigilia-skit-2026.firebasestorage.app",
  messagingSenderId: "210598059225",
  appId: "1:210598059225:web:e92d6b441d031a2a7fb2c8",
});

export const DEMO_PROJECT = Object.freeze({ projectId: "demo-vigilia", apiKey: "demo-key", authDomain: "demo-vigilia.firebaseapp.com" });

const LIVE_HOSTS = ["vigilia-skit-2026.web.app", "vigilia-skit-2026.firebaseapp.com"];

/** "emulator", "live-local", "live" or "hosted". */
export function backend(hostname = location.hostname) {
  if (hostname === "127.0.0.1" || hostname === "[::1]") return "emulator";
  if (hostname === "localhost") return "live-local";
  if (LIVE_HOSTS.includes(hostname) || hostname.endsWith(".vercel.app")) return "live";
  return "hosted";
}
