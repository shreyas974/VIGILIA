# Browser web app: build plan (software only)

Since [amendment v1.3](protocol/amendment_v1_3.md) (27 November 2026), VIGILIA runs as a browser
web app served by the VIGILIA server. There is no phone app; the earlier phone work is in
`archive/hardware/`. Until a revised ethics application is approved, only team members use the
app, on their own devices.

## What runs where

| Part | Runs in | Ready now | Still to build |
| --- | --- | --- | --- |
| Decision engine and safety guard | Browser (JavaScript) | Python engine, P1-P9 property tests, 6,463 reference decisions in `tests/reference_cases/engine.json.gz` | JavaScript port that reproduces every reference decision (within 1e-6, identical levels) |
| Engine settings | Browser, loaded at start | `docs/models/engine_v1.json` (tuned costs, persistence threshold 16, level thresholds) | Serve them with the app; never edited in the browser |
| Sound expert | Browser (microphone, 16 kHz mono) | Frozen YAMNet head, calibration and threshold (`docs/models/sound_v1.json`); YAMNet's log-mel front end in `src/vigilia/third_party/yamnet/` | Log-mel front end and YAMNet inference in plain JavaScript (no external runtime), checked against Python on fixed clips; no audio, features or embeddings leave the page |
| Place prior | Server forecast, browser lookup | `GET /v1/place/tiles/latest` (whole city), hourly forecaster | Hexagon outlines served with the tiles so the browser finds its own hexagon; the position is never sent |
| Route expert | Browser (Geolocation API) | Frozen route model (`docs/models/route_v1.json`, d = 100 m) | Corridors from the person's own earlier trips, kept in that browser's storage; start with the distance-to-corridor score |
| Movement | Browser (DeviceMotion API, phones only) | No concern model (no fall data) | Report the channel as available with no evidence until KFall access arrives |
| Session screens | Browser | Server endpoints for contacts, alerts and decisions | Start and end a session, the discreet check (L1), SOS, contacts, monitoring-loss notices (P7), decision upload |
| Contacts and alerts | Server | `/v1/contacts/*`, `/v1/alerts` (log only, ADR-0002) | Invitation page for contacts; delivery stays off |

## Build order

1. **W1 Engine in JavaScript.** Port `vigilia.engine` and `vigilia.temporal` to plain JavaScript
   modules; conformance tests with Node's built-in test runner against both reference files;
   seeded property tests for P1-P9.
2. **W2 App shell and place prior.** `/app` page served by FastAPI with the same look as the
   dashboard; tiles with hexagon outlines; local hexagon lookup.
3. **W3 Sound in the browser.** Log-mel front end and YAMNet inference in JavaScript, then the
   frozen head, smoothing over 3 frames and calibration; conformance on fixed clips; compute per
   update measured against the 100 ms target.
4. **W4 Route and movement.** Corridor storage and the distance score; motion availability.
5. **W5 Session flows.** Sessions, check, SOS, contacts, monitoring-loss notices, decision upload.
6. **W6 End-to-end tests.** Every flow in Chrome and Firefox (Firefox is not installed on this
   laptop yet); measure compute per update and monitoring time on the reference laptop.

## Targets (protocol v1.3, section 11)

| Target | Value |
| --- | --- |
| Update interval | Every 5 s |
| Compute per update | 95th percentile at most 100 ms in the browser on the reference laptop |
| Monitoring active (SC8) | At least 95% of session time; a paused page or lost permission is monitoring loss (P7) |
| End to end (SC8) | All flows pass in Chrome and Firefox |
| Python-JavaScript conformance | Within 1e-6 and identical levels, reasons and actions (engine); within 1e-9 (temporal) |

Name the reference laptop, operating system and browser versions before the first measurement.

## Known limits

- Browsers pause hidden tabs and may stop the microphone when the screen is off, so long
  sessions in a pocket are less reliable than an app; the app must say so and count it as
  monitoring loss.
- Reply delays use an assumed curve until StudentLife or K-EmoPhone data is available (H7 waits).
- No fall detection until KFall access is granted (H6 waits).
- Only 8 of the 15 target sounds were testable (FSD50K labels); the other 7 are untested.
- Live place forecasts treat weather as missing after 31 October 2026 until a weather feed is added.
