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

/**
 * Firebase App Check (reCAPTCHA Enterprise) for the real project on its production hosts only.
 * Empty until the site key is created in the Firebase console (App Check → Apps → reCAPTCHA
 * Enterprise); while it is empty App Check stays off and nothing else changes. See README.
 */
export const APP_CHECK_SITE_KEY = "";

/** Whether App Check runs for this backend mode: production hosts with a site key only. */
export const appCheckEnabled = (mode, siteKey = APP_CHECK_SITE_KEY) => mode === "live" && typeof siteKey === "string" && siteKey.length > 0;

/** Whether this configuration may talk to the local emulators: never a real project. */
export const usesEmulators = (mode, config) => mode === "emulator" && String(config?.projectId ?? "").startsWith("demo-");

export const DEMO_PROJECT = Object.freeze({ projectId: "demo-vigilia", apiKey: "demo-key", authDomain: "demo-vigilia.firebaseapp.com" });

const LIVE_HOSTS = ["vigilia-skit-2026.web.app", "vigilia-skit-2026.firebaseapp.com"];

/** "emulator", "live-local", "live" or "hosted". */
/**
 * The emulator ports for a page port. 5050 is the everyday app (npm start); 5150 is the test run
 * (firebase.test.json, made by web/scripts/test-config.mjs), so tests never meet a running app or its
 * voice service (5260 is served by nothing: the test pages see the voice service as off).
 */
export const EMULATORS = Object.freeze({
  5050: Object.freeze({ hosting: 5050, auth: 9099, firestore: 8080, hub: 4400, logging: 4500, websocket: 9150, voice: 5160 }),
  5150: Object.freeze({ hosting: 5150, auth: 9199, firestore: 8180, hub: 4410, logging: 4510, websocket: 9160, voice: 5260 }),
});
export const emulatorPorts = (port) => EMULATORS[Number(port)] ?? EMULATORS[5050];

export function backend(hostname = location.hostname) {
  if (hostname === "127.0.0.1" || hostname === "[::1]") return "emulator";
  if (hostname === "localhost") return "live-local";
  if (LIVE_HOSTS.includes(hostname) || hostname.endsWith(".vercel.app")) return "live";
  return "hosted";
}
