# Run VIGILIA

**In a hurry?** Double-click `start.cmd` in the VIGILIA folder, or run `npm start` in `web/`. How
the pages and Firebase fit together, in plain words: [HOW_IT_CONNECTS.md](HOW_IT_CONNECTS.md).

The everyday app is a static web app, served by **Vercel** at https://vigilia-skit.vercel.app. Its
backend is **Firebase Auth** and **Cloud Firestore** (region `asia-south1`, Mumbai), on Firebase's
free (Spark) plan. There is no server code: the backend runs in the app (`web/src/backend.js`) and the Firestore security rules
(`firebase/firestore.rules`) hold its guarantees (invitations, contacts who opt in, help requests
that reach only accepted contacts, alerts limited to 10 an hour, the session-record allowlist, data
deletion). Sessions are live (since 12 Dec 2026, with no demo mode): the frozen v1 sound expert on the microphone and the route expert on the browser's GPS go through the real decision engine in the person's browser. The Python code in `src/vigilia/` is the research pipeline that
trained and tested the models; it is not a server.

Maps: Overview, Nearby help and the session use live street maps (Leaflet 1.9.4, vendored from
npm, with OpenStreetMap's standard tiles). Overview and Nearby follow your position as you move
(the browser's location, kept on the phone); the session map follows you and shows the nearest police station and hospital. Only the map
images come from OpenStreetMap's tile servers.

Live sessions (switched on by the team on 12 Dec 2026, before an ethics review; the session page
says so): a signed-in person ticks a consent box, then the microphone feeds the frozen v1 sound
expert in a worker (`web/src/sound/`: YAMNet in plain JavaScript; its 13.9 MB `yamnet_web.bin` is
cached for a day) and, if they pick a usual route saved after an earlier walk of 200 m or more,
the browser's GPS feeds the route expert (`web/src/session/live.js`). No audio leaves the worker;
the engine decides every 5 s and the session ends by itself after 3 hours.

Help requests: in a live session, SOS, "I need help" and a confirmed emergency are written to each
accepted contact's inbox (`users/{contact}/inbox/{alert}`). The rules allow that only for a live
alert with one of those reasons that lists the contact, within 10 minutes of it, and only while the
contact still looks out for the sender. Contacts see it on Contacts and Overview, with a browser
notification while VIGILIA is open if they allowed one, and can mark it as seen. The location is
added only if the person approves sharing it, and then follows them (at most once a minute while
they move). There is no SMS, push or call; the app tells people to call 112 in danger. Alerts the
engine raises from the evidence alone are recorded with `delivered: false`.

Languages: English and Kannada (`web/src/i18n.js`, with the dictionary in `web/src/i18n-kn.js`). The
switch is in the top bar, on the sign-in pages and in Settings; the choice is kept on the device
and in the profile. The Kannada has not yet been reviewed by a native speaker.

Assistant: "Ask VIGILIA" on every signed-in page answers with Google Gemini through **Firebase AI
Logic** (Gemini Developer API, free tier; `web/src/ui/assistant.js`). It explains the app and the
page on screen, cannot act, never receives the person's position, and shows "Call 112" at once for
messages that sound like danger, whatever the model does. It was switched on for
`vigilia-skit-2026` on 9 Dec 2026 (the `firebasevertexai` and `generativelanguage` APIs and the AI
Logic config, as the console's **AI Logic → Get started → Gemini Developer API** does). It tries
`gemini-3.5-flash-lite` first (about 2-3 s on the free tier), then `gemini-3.8-flash` and
`gemini-2.5-flash` if a model is busy or silent for 25 s. It does not run on the emulators. Since 12 Dec 2026 AI Logic
accepts signed-in users only (`trafficFilter.firebaseAuthRequired`), so the public site key alone
cannot use the free Gemini quota. Every answer passes `web/src/assistant-guard.js` before it is
shown (claimed actions get a correction; invented phone numbers are removed).

Fair use: the rules give each person daily budgets (20 invitations, 60 saved sessions, 30 profile
changes; 10 alerts an hour), so one account cannot use up the free plan's 20,000 writes a day.

Timing: every backend operation and assistant answer leaves a `vigilia:*` entry in the browser's
performance timeline (DevTools > Performance). Set `localStorage.vigiliaDebug = "1"` to also log
them to the console as one JSON line each (operation, milliseconds, outcome; no personal data).

Pages: `/` landing, `/login`, `/signup`, `/verify` (check your inbox), `/reset`, `/setup` (get
ready), `/app` overview, `/session`, `/contacts`, `/invite?code=…`, `/activity`, `/nearby`,
`/research`, `/settings` (with account deletion) and `/help`.

## On this computer (emulators, no Firebase account needed)

Needs Node 24, Java 25 (firebase-tools 16 and later refuse older Java; Java 21 worked with 15.x)
and the Firebase CLI (`npm install -g firebase-tools`), plus the browser models once. On Windows:
`winget install -e --id Microsoft.OpenJDK.25`, and run the same commands in PowerShell (the
`&&` line becomes `cd web; npm start`). The Firebase CLI deletes `firebase-debug.log` in
the folder it runs from when it exits, so copy that log elsewhere first if you need it.

```sh
uv run python -m vigilia.sound.web_export      # sound expert port (research tests only; not deployed)
uv run python -m vigilia.route.web_export      # route expert
uv run python -m vigilia.data.bengaluru extract  # help places, Bengaluru Urban, Rural and South (from the local OSM extract)
uv run python -m vigilia.data.bengaluru build
cd web && npm start
```

`npm start` (`web/scripts/start.mjs`) checks Node, Java, the Firebase CLI and the ports, fetches the
packages the first time, builds (`npm run build`: the Firebase web SDK into `web/vendor`, the models,
each page's preload list, the offline page's version) and starts the emulators, then opens
http://127.0.0.1:5050. With `npm start -- --voice` (or `start-voice.cmd`) it also starts the live
voice conversation of [voice/README.md](../voice/README.md). The emulators alone:
`firebase --project demo-vigilia emulators:start --only auth,firestore,hosting`.

New accounts must verify their email. No email is sent here: "Check your inbox" has a button for it,
and the link is in the emulator log (or listed at `http://127.0.0.1:9099/emulator/v1/projects/demo-vigilia/oobCodes`).
Always pass `--project demo-vigilia`: a `demo-` project exists only in
the emulators, so nothing reaches real Firebase services. Accounts made here are emulator-only.

## The real project

The real Firebase project is `vigilia-skit-2026` (created 9 Dec 2026; Firestore in `asia-south1`;
alias `live` in `.firebaserc`, while the default stays the emulator-only `demo-vigilia`). The pages
are served by Vercel at **https://vigilia-skit.vercel.app** (since 21 Dec 2026); an older copy is
still on Firebase Hosting at https://vigilia-skit-2026.web.app. Opening the app at
**http://localhost:5050** talks to the real project, so real verification and password-reset emails
are sent; **http://127.0.0.1:5050** keeps using the emulators. See `web/src/firebase-config.js`.

Email links (verify, reset password) are handled by VIGILIA's own page `/action`. Two settings in the
console make them work on the Vercel site. First, `vigilia-skit.vercel.app` must be on the list under
Authentication → Settings → Authorized domains; until then the emails are sent without the way back
to the site (`emailWithReturn` in `web/src/firebase.js`). Second, set the action URL once
(Authentication → Templates → edit → Customize action URL): `https://vigilia-skit.vercel.app/action`
(or `http://localhost:5050/action` while testing on this computer); Google does not allow changing it
through the API on standard projects.
Email/Password sign-in is enabled from `firebase.json` (`firebase deploy --only auth --project live`); it is the only sign-in the app offers (the unfinished Google button was removed on 12 Dec 2026).

Publish the pages and, when they changed, the rules and indexes together:

```sh
cd web && npm run build && vercel deploy --prod && cd ..
firebase deploy --only firestore:rules,firestore:indexes --project live
```

## On Firebase (another project)

1. In the Firebase console create a project, add a **web app**, and enable **Authentication**
   (Email/Password), **Firestore** (region `asia-south1`) and **Hosting**. The free plan is enough.
2. `firebase use --add` and choose the project, then:

```sh
firebase deploy --only firestore:rules,firestore:indexes,auth,hosting
```

Hosting runs `web/scripts/build.mjs` first (it also writes each page's `modulepreload` list, so a page fetches all its modules in one round); the models must exist under `data/processed/web_models`.
Microphone and location work only over HTTPS, which Firebase Hosting provides.

## Checks

```sh
uv run pytest                 # research pipeline, browser ports, and the emulator test below
cd web && npm test            # engine, temporal, sound and route conformance, nearby
firebase --project demo-vigilia emulators:exec --only auth,firestore "node --test web/test-backend/backend.test.mjs"
```

`.github/workflows/ci.yml` runs the unit, rules and backend tests on every push; it can also be
started by hand from the repository's Actions tab.

`tests/test_firebase.py` runs the backend tests and `web/e2e/app.e2e.mjs` (headless Chrome: the log-in wall, sign up, verify, get ready, the Kannada switch, a live session on Chrome's fake
microphone and a set position, save, Activity, Nearby help) on the emulators.

## Scope

- Help requests reach accepted contacts only inside VIGILIA, only from live sessions, and only
  when the person asked for help; their location only when they approve. Everything else is
  recorded with `delivered: false`.
- Only VIGILIA's own pages may use the microphone and location (Permissions-Policy in
  `firebase.json` and `web/vercel.json`): the microphone and the motion sensor in a live session,
  location in a live session and on the Overview and Nearby maps once the person allows it. The
  camera stays off. The
  Content-Security-Policy allows no third-party scripts, styles or fonts. HTML, JS and CSS are
  revalidated on every load (`Cache-Control: no-cache`), so a deploy never mixes old and new
  modules.
- Contacts opt in with one-time codes that expire after 7 days; either side can end the link.
- People can delete their account and everything stored about it from Settings → Delete account.
- What the free plan cannot do without server code: an account deleted from the Firebase console
  (not from Settings) leaves its data behind; a help request reaches a contact when VIGILIA is open
  on their device (a push to a closed app needs server code); invitations that expire unused are withdrawn when
  their sender next opens Contacts rather than by a daily job; the cap of 20 contacts is kept by
  the app, not the rules; and the rules check every level, reason and event kind in a session
  record but cannot check that each time and estimate is a number. A modified app can only affect
  its own records.
