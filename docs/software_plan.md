# Browser web app: build plan (software only)

Since [amendment v1.3](protocol/amendment_v1_3.md) (27 November 2026), VIGILIA runs as a browser
web app served by the VIGILIA server. There is no phone app; the earlier phone work is in
`archive/hardware/`. Until a revised ethics application is approved, only team members use the
app, on their own devices.

## What runs where

| Part | Runs in | Ready now | Still to build |
| --- | --- | --- | --- |
| Decision engine and safety guard | Browser (JavaScript) | Done (W1): `web/src/engine.js`, `guard.js`, `types.js`; matches all 6,463 reference decisions | Nothing for the engine itself |
| Engine settings | Browser, loaded at start | `docs/models/engine_v1.json` (tuned costs, persistence threshold 16, level thresholds) | Serve them with the app; never edited in the browser |
| Sound expert | Browser (microphone, 16 kHz mono) | Frozen YAMNet head, calibration and threshold (`docs/models/sound_v1.json`); YAMNet's log-mel front end in `src/vigilia/third_party/yamnet/` | Log-mel front end and YAMNet inference in plain JavaScript (no external runtime), checked against Python on fixed clips; no audio, features or embeddings leave the page |
| Place prior | Server forecast, browser lookup | `GET /v1/place/tiles/latest` (whole city), hourly forecaster | Hexagon outlines served with the tiles so the browser finds its own hexagon; the position is never sent |
| Route expert | Browser (Geolocation API) | Frozen route model (`docs/models/route_v1.json`, d = 100 m) | Corridors from the person's own earlier trips, kept in that browser's storage; start with the distance-to-corridor score |
| Movement | Browser (DeviceMotion API, phones only) | No concern model (no fall data) | Report the channel as available with no evidence until KFall access arrives |
| Session screens | Browser | Server endpoints for contacts, alerts and decisions | Start and end a session, the discreet check (L1), SOS, contacts, monitoring-loss notices (P7), decision upload |
| Contacts and alerts | Server | `/v1/contacts/*`, `/v1/alerts` (log only, ADR-0002) | Invitation page for contacts; delivery stays off |

## Build order

1. **W1 Engine in JavaScript. Done 27 November 2026.** `web/src/` (`engine.js`, `guard.js`,
   `types.js`, `temporal.js`, no dependencies) reproduces all 6,463 reference decisions (largest
   difference 1.4e-14) and every temporal case; seeded property tests show P1-P9 under four
   configurations, and deliberately broken copies of the guard and engine fail them. `pytest`
   runs these tests through `tests/test_web.py`.
2. **W2 App shell and place prior. Done 8 December 2026.** `/app` (`web/session.html`,
   `web/src/session/`) is served by FastAPI in the same look as the explorer. The place prior uses
   the public forecast and hexagon outlines; the browser finds its own hexagon
   (`place.js`, point in polygon) and uses it only while the forecast window covers the present,
   otherwise the place term is neutral. Only `/app` may ask for the microphone, location and motion
   (Permissions-Policy).
3. **W3 Sound in the browser. Done 8 December 2026.** `web/src/sound/`: log-mel front end with
   TensorFlow's own mel matrix, YAMNet in plain JavaScript (batch norm folded into the weights by
   `vigilia.sound.web_export`), the frozen head reading float16 embeddings, 3-frame smoothing and
   calibration, in a web worker; browser audio processing (echo cancellation, noise suppression,
   gain) is turned off. Conformance on four fixed signals against TensorFlow and NumPy: largest
   differences 8.8e-5 (log-mel), 1.1e-5 (embeddings), 3.0e-4 (frame logits), 8.1e-5 (frame LLR).
   Live (streaming) scoring gives the same frames as whole-clip scoring.
4. **W4 Route and movement. Done 8 December 2026.** The frozen 5-minute departure model runs in
   the browser (trees exported by `vigilia.route.web_export`; LLRs match within 1e-9) on the
   distance to a corridor the person chose to remember, kept in that browser only. A corridor here
   is the line of one earlier trip, not OpenStreetMap road edges from map matching. Forecast timing
   follows the research pipeline (every 30 s after 60 s, within 100 m, fix at most 60 s old).
   Motion is watched for availability only (no fall model until KFall access).
5. **W5 Session flows. Done 8 December 2026.** Start and end a session, the engine every 5 s,
   the discreet check, SOS (same update, P2), help reply, confirmation (L4 only after it, P1), the
   location-approval prompt (sharing not built), monitoring-loss notices (P7), contacts with
   one-time invitation codes (`/app/contacts`), alerts recorded on the server in pilot mode (never
   delivered) and decision upload only by the person's choice.
6. **W6 End-to-end tests. Done in Chrome, 8 December 2026; Firefox not covered.** Headless Chrome
   with a fake microphone and an emulated walk along a remembered route
   (`web/e2e/session.e2e.mjs`): a short synthetic-audio run is part of `pytest`
   (`tests/test_browser_e2e.py`), and `python -m vigilia.evaluation.browser_e2e` ran three sessions
   on development audio ([results](results/browser_e2e_2026_12_08.json)).

### Measured on the reference laptop (8 December 2026)

Intel i5-11400H (12 threads), Ubuntu 22.04 (Linux 6.8), Chrome 156.0.8078.79 headless, three
sessions of 72-78 s on TAU development recordings with one FSD50K development "val" clip spliced in
(seeded draws, all reported; no test split read).

| Measure | Result | Target |
| --- | --- | --- |
| Engine and guard per update | 95th percentile 0.36-0.48 ms | 100 ms: met |
| Sound expert per frame (worker) | median 76-80 ms, 95th percentile 92 ms | not a protocol target |
| Sound expert per 5-second update (about 10.4 frames, in the worker) | about 0.96 s of compute (95th percentile per frame x 10.4) | 100 ms: **not met** if the sound pipeline counts as per-update compute; it runs continuously off the main thread, using about a fifth of one core |
| Monitoring active | 100% in all three sessions (page on screen) | 95%: met in these short runs; long, screen-off and phone sessions not measured |
| Flows | sessions, check, reply, SOS, confirmation, contacts, alert recording, decision upload, route evidence | all pass in Chrome; Firefox not installed |
| Browser vs Python on the same soundtrack | correlation 0.83-0.98, median absolute LLR difference 0.69-0.79 | the fake microphone resamples the file, so live audio is not identical; exactness is tested on fixed signals |
| Inserted target sounds | distress vocalisation: no check (peak frame LLR 0.27, threshold 1.56); impact: peak 3.43, but no new check because an earlier check at 10 s (everyday audio, peak 1.10, with motion off) started the 10-minute cooldown; impact: peak 1.15, below the frame threshold, yet the accumulated evidence gave a check 4.8 s after onset | consistent with the 38% of timed events missed in the validation replays; three draws are not an evaluation |

No frame passed the operating threshold outside the inserted clips (about 3.5 minutes of everyday
audio in total), but one discreet check came from everyday audio while motion was off.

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
