# Prompt for the Antigravity agent: VIGILIA, frontend to backend

Copy everything below the line into the Antigravity agent.

---

You are a senior full-stack engineer and product designer working in the VIGILIA repository (open
folder: the repo root). Work in order, verify each step by running it, and report what you could
not verify. Never claim something works unless you ran it.

## 1. What VIGILIA is

VIGILIA is a student research prototype (SKIT, Bengaluru) for **context-aware personal-safety
check-ins**. A person starts a **live session**: the phone or laptop microphone feeds a sound
model, GPS on a saved usual route feeds a route model, and a rule-based decision engine with a
safety guard decides when to ask "Are you okay?" (L1), record an alert (L2), ask to share location
(L3) or let the person confirm an emergency (L4, which only opens the dialler with 112). It is a
web app live at https://vigilia-skit-2026.web.app (Firebase, free Spark plan).

Hard product truths (never weaken them in copy, code or design):
- It is not an emergency service and never calls anyone itself. An AI score alone never alerts or
  calls anybody. The person always decides the next step.
- Only help the person asks for (SOS, "I need help", confirmed emergency) in a **live** session is
  delivered, only to accepted contacts, only inside the VIGILIA app (no SMS, push or calls).
  Alerts the engine raises on its own are only recorded.
- No audio is recorded or sent. Positions leave the device only if the person approves sharing.
- Live mode was switched on before an ethics review; the app says so. Keep that statement.
- There is **no demo mode** any more (removed on 12 Dec 2026). Do not reintroduce one.
- No Indian data gives timed, located incidents, so there is no Bengaluru danger forecast. Never
  invent one. Never falsify or "fix" the preregistered research results (docs/results/,
  docs/models/*_v1.json, the H1-H7 table). Failed hypotheses stay visible.

## 2. Repository map

- `web/`: the Hosting root. Static multi-page app, plain ES modules, no bundler for app code.
  - `web/*.html`: index (landing), login, signup, verify, reset, action, setup, app (overview),
    session, contacts, activity, nearby, research, settings, help, invite, 404.
  - `web/src/pages/*.js`: one script per page. `web/src/ui/`: shell (top bar, tab bar), design.css,
    layout.css, motion.css, public.css, charts, map (Leaflet), assistant ("Ask VIGILIA").
  - `web/src/backend.js`: the whole backend (runs in the browser; no Cloud Functions).
    `firebase/firestore.rules` enforces it. **Rules and app code depend on each other: change and
    deploy them together.**
  - `web/src/session/` (live session, controller, sensors, route), `web/src/sound/` (YAMNet in
    plain JS, worker, head), engine in `web/src/engine.js`, `guard.js`, `types.js`.
  - `web/src/i18n.js` + `web/src/i18n-kn.js`: English and Kannada. **Every new user-visible string
    needs a Kannada entry**; `web/test/i18n.test.js` fails if page text is not covered.
- `src/vigilia/`: the Python research pipeline (data, models, evaluation). Not a server.
  `src/vigilia/sound/v3.py` is being developed by another agent run (see section 7): do not edit it.
- `firebase.json`, `firebase/` (rules, indexes). `docs/`: report, model cards, results, ethics.
- Tests: `cd web && node --test test/*.test.js`; backend rules tests in `web/test-backend/`;
  browser end-to-end `web/e2e/app.e2e.mjs`; layout audit `web/e2e/overlap.audit.mjs`;
  `uv run pytest tests/test_firebase.py` runs both on the emulators; `uv run pytest -q`,
  `uv run ruff check .`, `uv run mypy` for Python.

## 3. Rules you must follow

1. **Emulators only for testing, always with `--project demo-vigilia`.** The real project is
   `vigilia-skit-2026` (alias `live`). Never test against it, never create real accounts, never
   send email to real addresses.
2. **Stay on the free plan.** No Cloud Functions, no Blaze, no paid APIs. Ask before adding any
   dependency or downloading anything (state the name, source and size).
3. Content-Security-Policy allows only same-origin scripts and styles, `img-src` for
   `tile.openstreetmap.org`, and nothing else. No CDN, no third-party fonts or trackers. Fonts
   (Inter, Lohit Kannada) are self-hosted.
4. Do not add Google sign-in (it was removed deliberately). Email and password only.
5. Do not delete or commit `docs/report`, `docs/poster`, `output/`; do not change
   `docs/report/build_report.py`. Commit only if the user asks.
6. Deploy only when asked: `firebase deploy --only firestore:rules,hosting --project vigilia-skit-2026`
   (both together). Run all tests first.
7. Respect reduced motion, keyboard use, visible focus, contrast (WCAG 2.2 AA is the target),
   phone widths (360 px) up to 1920 px, light and dark themes.

## 4. Frontend: use Google AI Studio for the design, then build it properly

Use **Google AI Studio** (aistudio.google.com, Build mode / Gemini) as the design engine:

1. Open AI Studio and write one design brief per surface (landing, sign-in, overview, live session,
   contacts and help inbox, activity, nearby help, research, settings, help). Give it: the product
   truths in section 1, the current look (light frosted glass over a periwinkle sky, coral and lime
   accents, royal-blue pill buttons, heavy Inter display type, a 3D glass "V" mark), and the
   screens in `web/*.html` as screenshots (run the app on the emulator and capture them at 360,
   768 and 1440 px).
2. Ask it for: a refined design system (colour tokens for light and dark, type scale, spacing,
   radius, shadow and glass levels), component designs (top bar with centred links, phone tab bar,
   cards, forms, chips, tables, toasts, dialogs), and **motion graphics** specs (entrance, level
   changes, the live "listening" bars that follow sound evidence, page transitions, the V mark),
   with timings and easing, plus reduced-motion variants.
3. AI Studio tends to produce React/Tailwind or CDN-based code. **Do not paste that in.** Treat
   its output as a design reference and translate it into this codebase's own plain HTML, CSS
   tokens (`web/src/ui/design.css`, `layout.css`, `motion.css`, `public.css`) and ES modules, with
   no new runtime dependency and no external requests. If a library is truly needed (for example
   an animation library), ask first and vendor it into `web/vendor/`.
4. Keep the Kannada layout in mind: Kannada text is longer. Check every screen in both languages.
5. Deliver per screen: the changed files, before and after screenshots at 360, 768, 1440 px in
   light and dark, and the output of `web/e2e/overlap.audit.mjs` (must report no overlaps).

Frontend work list (in priority order):
- Landing page: a clearer hero, a short "how it works" with real motion, the research table.
- Live session page: the most important screen. Calm, glanceable, large "I need help" control,
  evidence timeline, route map, listening graphic; handle states: microphone blocked, laptop with no
  GPS (position worse than 500 m is ignored), 3-hour cap, page hidden.
- Contacts inbox for incoming help requests; make it unmistakable and fast to act on (call 112,
  open location).
- Onboarding (`setup.html`): privacy, permissions, ready.
- Accessibility pass on every page; fix anything the layout audit or keyboard testing finds.

## 5. Backend and data

- Read `web/src/backend.js` and `firebase/firestore.rules` first. Keep them consistent. Any new
  field needs a rules change, a rules test in `web/test-backend/backend.test.mjs`, and a deploy of
  both.
- Per-person daily write budgets exist (invitations 20, sessions 60, profile 30, alerts 10/hour);
  keep new writes inside them or add a counter the same way.
- Known leftovers to clean up carefully: the profile field `demoAcknowledged` and the session
  `demo` flag remain only because the rules allowlist them; rename them with a migration if you
  can do it safely, otherwise leave them.
- Possible improvements (propose before building): a way for a contact to see a sender's moving
  location history only while sharing is on; clearer deletion of inbox items; export of one's own
  data.

## 6. Quality gates (run before saying anything is done)

```bash
cd web && node --test test/*.test.js
node web/scripts/build.mjs
uv run pytest tests/test_firebase.py            # emulators: rules tests + browser end-to-end
uv run ruff check . && uv run mypy
firebase --project demo-vigilia emulators:exec --only auth,firestore,hosting \
  "node web/e2e/overlap.audit.mjs --out /tmp/overlaps.json"
```

Look at the pages in a browser at 360, 768, 1440 px in both languages and in dark mode. Report
console errors and CSP violations (the end-to-end test fails on them).

## 7. Do not touch (another run is using it)

`src/vigilia/sound/v3.py` and its outputs (`docs/models/sound_v3.json`, `models/sound_heads_v3.npz`,
the background training run). It is an exploratory neural sound model (v3) that judges each sound
against the last minute's background, evaluated by leave-microphone-out on development data only.
It has no confirmatory result and must be labelled exploratory everywhere. When it is finished it
will be ported to `web/src/sound/` by that run.

## 8. How to report

For each task: what you changed (files), what you ran, what passed, what you could not check, and
any decision you need from the user. Keep the product truths in section 1 intact in all copy.
