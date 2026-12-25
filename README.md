# VIGILIA

Research software for **context-aware personal-safety risk forecasting and adaptive intervention**.

VIGILIA is a research prototype. It does not guarantee anyone's safety, it does not predict
crime, and an AI score alone never contacts emergency services.

## Objectives (fixed)

1. **Predictive Danger Forecasting.** Develop a temporal multimodal AI model to forecast emerging
   personal-safety risks before critical escalation, using acoustic, mobility, location, route,
   and environmental context.
2. **Adaptive Intervention Decision.** Develop an adaptive decision engine to select the
   appropriate intervention level based on predicted risk, uncertainty, persistence of evidence,
   and user response, while minimizing false alarms and delayed intervention.

## Status

| Milestone | State |
| --- | --- |
| M0 Research and setup | Done in the repository; remaining team steps in [docs/m0/M0_report.md](docs/m0/M0_report.md) |
| M1 Data platform | Tier-1 datasets validated; splits in `configs/splits/`; see [docs/m1/M1_log.md](docs/m1/M1_log.md) |
| M2 Temporal processing | Module and property tests done; see [docs/m2/M2_notes.md](docs/m2/M2_notes.md) |
| M3-M13 Experts, fusion, engine | Research components implemented (the research server was replaced by Firebase on 8 Dec 2026); failed and deferred hypotheses remain. Recorded evaluations on 23 Nov 2026: [docs/results/summary.md](docs/results/summary.md) |
| Everyday app (8 Dec 2026) | A web app for daily users in Bengaluru, served by Vercel, with Firebase's free plan as its backend (Auth and Firestore in `asia-south1`; the backend code runs in the app under Firestore security rules), live at https://vigilia-skit.vercel.app, with live OpenStreetMap street maps and an "Ask VIGILIA" assistant (Gemini through Firebase AI Logic): live sessions (since 12 Dec 2026; no demo mode) with the sound and route experts and the engine running in the browser, trusted contacts by one-time invitation, help requests delivered to accepted contacts inside the app, English and Kannada, nearby police stations, hospitals and pharmacies from OpenStreetMap, and account deletion. Evaluation: [docs/EVALUATION_2026_12_08.md](docs/EVALUATION_2026_12_08.md); measurements of the browser models: [docs/software_plan.md](docs/software_plan.md) |

## The everyday app

A web app for daily users in the Bengaluru districts, live at https://vigilia-skit.vercel.app. Vercel
serves the pages; the backend is Firebase's free plan (Auth, Firestore in `asia-south1`) with no
server code: it runs in the app and the Firestore security rules enforce it.

**Try it on this computer:** double-click `start.cmd`, or run `npm start` in `web/`. It uses practice
accounts only. **How the pages and Firebase connect, in plain words:**
[docs/HOW_IT_CONNECTS.md](docs/HOW_IT_CONNECTS.md).

- **Live sessions (with an account; there is no demo mode since 12 Dec 2026):** the frozen sound expert (v1) listens
  through the microphone and, on a usual route you saved, the route expert follows your GPS; the
  same engine decides every 5 seconds, and you see when it checks on you, why ("Why this check-in?"), and that the next step stays yours. No audio is recorded, kept or sent, and a session stops by
  itself after 3 hours. The team switched live sessions on before an ethics review, and the app
  says so.
- **With an account:** sessions saved to Activity, a trusted circle by one-time invitation links,
  and account deletion. When you ask for help in a live session (SOS, "I need help", or confirming
  an emergency), your accepted contacts see it in their VIGILIA app (Contacts and Overview, plus a
  browser notification while VIGILIA is open, if they allowed one), with your location only if you
  approve sharing it. It is not an SMS or a call. Alerts the engine raises from the evidence alone,
  are only recorded.
- **English or ಕನ್ನಡ:** switch in the top bar, on the sign-in pages or in Settings. The Kannada
  has not yet been reviewed by a native speaker.
- **Around you:** a live street map of your real location (never a made-up one) with the nearest
  police station and hospital; nearby hospitals, police and pharmacies across Bengaluru Urban,
  Rural and South from OpenStreetMap; on a device without GPS, type your area instead.
- **Ask VIGILIA:** an assistant (Gemini through Firebase AI Logic, signed-in users only) that
  explains the app and the page on screen. "Call 112" appears at once for messages that sound like
  danger, and every answer is checked before it is shown: claims that it alerted or called anyone
  get a correction, and invented phone numbers are removed.
- **Fair use on the free plan:** per-person daily budgets (20 invitations, 60 saved sessions, 30
  profile changes, 10 alerts an hour), enforced by the database rules.
- **Without internet:** a banner says that help requests cannot be sent, a page that cannot be
  fetched is replaced by one with "Call 112", and nothing is ever sent later by itself.
- The research results, including the tests that did not pass.

Everything about running and publishing it: [docs/LOCAL_SETUP.md](docs/LOCAL_SETUP.md). No Indian data
supports a danger forecast, so the app makes none ([evaluation](docs/EVALUATION_2026_12_08.md)).

### Security settings kept in the consoles

The Firestore rules (`firebase/firestore.rules`) are the backend: they enforce every limit
(contacts, alerts an hour, daily budgets, invitation expiry). Rules tests: `cd web && npm run test:rules`.
Deploy them with `firebase deploy --only firestore:rules,firestore:indexes --project live`.

The Firebase web API key in `web/src/firebase-config.js` identifies the app and is public by
design; restrict it in the Google Cloud console (APIs & Services → Credentials → the "Browser key"
of `vigilia-skit-2026`):

- **Application restrictions:** HTTP referrers `https://vigilia-skit.vercel.app/*`,
  `https://vigilia-skit-2026.web.app/*`, `https://vigilia-skit-2026.firebaseapp.com/*` and
  `http://localhost/*` (plus `http://localhost:5050/*`).
- **API restrictions:** Identity Toolkit API, Token Service API, Cloud Firestore API, Firebase App
  Check API, and the Firebase AI Logic / Generative Language APIs the assistant uses.

Firebase App Check (reCAPTCHA Enterprise) is wired in for the production hosts but stays off
until it has a site key: create a reCAPTCHA Enterprise key for the domains above, register it
under Firebase console → App Check → Apps, put it in `APP_CHECK_SITE_KEY` in
`web/src/firebase-config.js`, deploy, check the App Check metrics show verified requests, and
only then turn on enforcement for Firestore, Authentication and AI Logic.

## Quick start

Requires [uv](https://docs.astral.sh/uv/). uv installs the pinned Python version (3.12) itself.

```bash
uv sync --locked             # create .venv with locked dependencies
uv run pytest                # run the test suite
uv run ruff check .          # lint
uv run mypy                  # type check
uv run python -m vigilia.registry.render --check docs/data/licence_register.md
```

## Data

Data is downloaded by code into the data root (`$VIGILIA_DATA_DIR`, default `data/`, ignored by
Git). Each download is recorded in a checksummed lock under `configs/data_locks/`. Rules:
[docs/data/handling_rules.md](docs/data/handling_rules.md).

```bash
uv run python -m vigilia.data.sf_dispatch fetch --start 2014-12 --end 2026-10  # SF closed calls
uv run python -m vigilia.data.sf_dispatch validate   # typed Parquet + docs/data/validation/ report
uv run python -m vigilia.data.sf_dispatch verify     # re-check every file against its lock
uv run python -m vigilia.data.recorder               # one snapshot of the SF real-time feed
uv run python -m vigilia.data.explore_sf             # training-period exploration report
uv run python -m vigilia.data.files fetch uci_har    # file datasets listed in configs/sources/
uv run python -m vigilia.temporal.quality            # stream-quality report on real WISDM streams
```

## Models: develop, then test once

Each expert has a `develop` step (training and validation data only; freezes the models and writes
a card in `docs/models/`) and a `test` step that records the opening in
[docs/protocol/test_opening_log.md](docs/protocol/test_opening_log.md) before reading any test
data. Run `test` only after the team approves it and the frozen code is committed.

```bash
uv run python -m vigilia.data.splits check           # splits still match the data and digests
uv run python -m vigilia.place.run develop           # place and time (H1), 2015-2024 only
uv run python -m vigilia.movement.run develop        # movement experts and fusion (H3, H5)
uv run python -m vigilia.route.run develop           # route expert (H4a, H4b)
uv run python -m vigilia.sound.embed ARCHIVE OUT --prefix FSD50K.dev_audio/   # YAMNet frames
uv run python -m vigilia.sound.run develop           # sound expert (H2, as amended in v1.1)
uv run python -m vigilia.place.run test --opened-by "Name, role"              # once, after approval
```

Exploratory follow-ups (9 Dec 2026), on development data only; they do not change H2-H4
(cards: `docs/models/sound_v2.md`, `movement_v2.md`, `route_v2.md`):

```bash
uv run python -m vigilia.sound.v2 develop            # sound v2: small gain, within noise
uv run python -m vigilia.sound.demo_track            # demo soundtrack scored by sound v2
uv run python -m vigilia.movement.v2 develop         # movement v2: beats v1, level with the rule
uv run python -m vigilia.route.v2 develop            # route v2: worse than distance (negative)
```

## Decision engine and browser models

```bash
uv run pytest tests/test_engine_properties.py        # safety properties P1-P9 (2,000 cases each)
VIGILIA_PROPERTY_EXAMPLES=100000 uv run pytest tests/test_engine_properties.py   # optional extended property-test budget; not the current CI default
uv run python -m vigilia.engine.reference tests/reference_cases/engine.json.gz   # browser-port cases
uv run python -m vigilia.sound.web_export            # sound expert for the browser (+ reference cases)
uv run python -m vigilia.route.web_export            # route expert for the browser (+ reference cases)
(cd web && node --test test/*.test.js)              # browser engine vs Python, P1-P9 (also run by pytest)
uv run python -m vigilia.data.bengaluru extract      # help places, Bengaluru Urban, Rural and South (local OSM extract)
uv run python -m vigilia.data.bengaluru build        # the app file for those places
uv run python -m vigilia.data.recorder               # archive the live dispatch feed (every 10 minutes)
```

## Repository layout

```text
configs/datasets.yaml        Every dataset: source, licence, access, role (single source of truth)
src/vigilia/registry/        Loads and validates the manifest; renders the licence register
src/vigilia/protocol/        Frozen label definitions for evaluation protocol v1
src/vigilia/data/            Registry-gated downloads, checksummed locks, validation, feed recorder
src/vigilia/temporal/        Temporal processing: clean, common clock, gap policy, filters, windows, scaling
src/vigilia/place/           Place-and-time expert: H3 cells, features, seasonal, self-exciting, LightGBM
src/vigilia/movement/        ExtraSensory sensor-group experts, movement baselines (H3), fusion test (H5)
src/vigilia/sound/           YAMNet frames, the sound head, calibration (H2)
src/vigilia/route/           Stay points, HMM map matching, corridors, departure forecasts (H4)
src/vigilia/fusion/          Likelihood-ratio fusion and the stacking rule
src/vigilia/engine/          Decision engine and safety guard (P1-P9), reference cases for the browser port
src/vigilia/replay/          Replay harness and fixed-rule baselines (T3, T4, H7)
web/                         everyday app (Firebase Hosting); firebase/ security rules (the backend)
src/vigilia/evaluation/      Shared metrics (AUPRC, F1, calibration, Cllr) and the person bootstrap
src/vigilia/third_party/     Vendored YAMNet code (Apache 2.0) with its notice
web/                         The browser app: engine, safety guard and temporal processing in plain JavaScript
configs/splits/              Data splits by person or time, with SHA-256 digests
configs/data_locks/          Checksummed lock per downloaded dataset (the data version results cite)
configs/sources/             File lists (URL, path, publisher checksum) for file-published datasets
tests/                       Unit and property-based tests; reference_cases/ for the browser port
docs/protocol/               Evaluation protocol (frozen before any test data is opened)
docs/research/               Prior-art and literature search
docs/legal/                  Law, licence and app-store review
docs/ethics/                 Ethics application, information sheet, consent form, data plan
docs/access_requests/        Text for restricted-dataset access requests
docs/decisions/              Architecture decision records
docs/m0/, docs/m1/, docs/m2/   Milestone reports and logs
docs/data/licence_register.md  Generated from configs/datasets.yaml (do not edit by hand)
docs/data/validation/        Validation report per dataset
```

## Rules that apply to every contribution

- **No data in Git.** Datasets are downloaded by code and recorded in checksummed locks.
- **No invented data in results.** Generated data may appear only in unit tests, clearly marked.
- **The protocol is frozen first.** Label definitions and metrics are fixed before test data is opened.
- **Safety rules are tested.** Any change to decision or safety code must keep every
  property-based safety test passing.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the full standards.
