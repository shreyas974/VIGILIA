# Software status (milestones M3-M13)

**Research milestone date:** 23 November 2026. **Consumer software is not complete.**
The earlier component research milestone was completed; browser sensing, consumer identity,
real delivery and validation remain unfinished. See [the 2.0 feature inventory](FEATURE_INVENTORY.md). The five test splits were opened
once each, after approval of amendments v1.1 and v1.2 and after logging each opening against
commit a29091f. Confirmatory results: [results/summary.md](results/summary.md). Since 27 November
the project is software only ([amendment v1.3](protocol/amendment_v1_3.md)); next is the browser
web app ([software_plan.md](software_plan.md)). Development numbers below come from
training and validation data only.

## Confirmatory results (test data, Holm over 8 tests)

| Test | Result |
| --- | --- |
| H1 place and time beats seasonal history | **Passes**: deviance gain 0.0066 (0.0065-0.0067); calibration slope 0.996, observed/predicted 0.978 |
| H2 sound expert beats raw YAMNet | **Passes**: AUPRC 0.623 vs 0.423 on 10,231 FSD50K clips (8 of 15 classes); Cllr 0.69 |
| H3 movement expert beats simple baselines | Does not pass: macro-F1 0.424 vs 0.432 for the rule baseline |
| H4a, H4b route expert | Does not pass: +0.003 and +0.006 AUPRC over the distance score, 11 test people |
| H5 fusion non-inferior to joint model | **Passes**: mean AUPRC 0.534 vs 0.514; fused calibration error 0.028 |
| H6, H7 | Not run: no KFall access; no reply-delay data |

Also measured: 1.09 sound false alarms per hour on 2.7 hours of held-out TAU audio (set at 1.0);
with sensors removed, fused AUPRC fell slightly more than the joint model's (O1.6, not met); the
neighbourhood audit flags Presidio (observed 9% of predicted); the household-suffix label variant
counted the same calls as the primary label, consistent with domestic-violence calls being
published without a location.

## What is built

| Part | Module | State | Evidence |
| --- | --- | --- | --- |
| Data splits | `vigilia.data.splits` | Written with SHA-256 digests | `configs/splits/`; `splits check` passes |
| Place and time (M07, H1) | `vigilia.place` | Frozen at H3 resolution 9 (997 hexagons) | [card](models/place_time_v1.json) |
| Movement and sensor-group experts (M05, M08; H3, H5) | `vigilia.movement`, `vigilia.fusion` | Frozen: 5 folds x 10 labels x (3 groups + 3 joint models) | [card](models/extrasensory_experts_v1.json) |
| Route (M06, H4a, H4b) | `vigilia.route` | Frozen; d = 100 m | [card](models/route_v1.json) |
| Sound (M04, H2) | `vigilia.sound` | Head and threshold frozen | [card](models/sound_v1.json) |
| Decision engine and safety guard (M09, M11, M12) | `vigilia.engine` | Done; properties P1-P9 as property tests | `tests/test_engine_properties.py` |
| Phone engine (M11) | `archive/hardware/engine-kotlin/` | Archived on 27 Nov 2026 (software only); it matched Python on all 6,463 reference decisions (largest difference 7e-15) | Reference cases kept in `tests/reference_cases/engine.json.gz` |
| Browser engine (W1) | `web/src/` | Done on 27 Nov 2026; matches Python on all 6,463 reference decisions (largest difference 1.4e-14) and on every temporal case; P1-P9 hold under four configurations | `web/test/`, run by `tests/test_web.py` |
| Browser session (W2-W6) | `web/session.html`, `web/src/session/`, `web/src/sound/` | Done on 8 Dec 2026: `/app` runs the engine every 5 s with the frozen sound expert (YAMNet, head, smoothing and calibration in plain JavaScript, in a worker), the route expert on a corridor kept in the browser, motion availability and the local place lookup; checks, SOS, help, confirmation, contacts (`/app/contacts`), decision upload by choice; delivery off. Since 12 Dec 2026 `/session` is live only (the demo mode was removed; switched on before an ethics review): microphone and GPS through the same engine, with help the person asks for delivered to contacts in the app | Sound matches Python on fixed signals (largest LLR difference 8e-5); route matches the frozen model (1e-9); headless Chrome runs: [browser_e2e](results/browser_e2e_2026_12_08.json) |
| Everyday app on Firebase | `web/`, `firebase/` | Done on 8 Dec 2026: Hosting, Auth (email and password), Firestore rules as the backend since 9 Dec 2026, on the free plan with no Cloud Functions (invitations that expire, contacts accepted only by themselves, help requests delivered only to accepted contacts' in-app inboxes, alerts limited to 10 an hour, daily write budgets, session-record allowlist, data deletion); Bengaluru help places from OpenStreetMap; glass redesign with self-hosted Inter and Lohit Kannada; English and Kannada interface since 12 Dec 2026 | `web/test-backend/` (16 tests, including direct writes that try to get around the rules) and a headless Chrome session on the emulators (`tests/test_firebase.py`); [evaluation](EVALUATION_2026_12_08.md) |
| Replays and engine tuning (M09, H7) | `vigilia.replay` | Engine tuned on validation replays; test replays wait for amendment v1.2 | [engine card](models/engine_v1.json) |
| Server (M13) | removed 8 Dec 2026 | The FastAPI research server (tiles, contact opt-in, alert log, live San Francisco forecaster) was replaced by the Firebase backend of the everyday app; its code is in Git history (commit `42c2659`) | Its measured p95 of 22 ms at 50 requests/s stays as a historical result |
| Raw-data archive in Google Drive | `vigilia.data.archive` | Code and guide done; needs rclone installed and Drive connected by the account owner | [guide](data/archive.md) |

## Development results

### Place and time (2024 tuning year)

| Resolution | Horizon | Deviance: seasonal | self-exciting | LightGBM | PAI at 5%, LightGBM | Calibration slope |
| --- | --- | --- | --- | --- | --- | --- |
| 7 (33 cells) | 1 h | 0.4694 | 0.4613 | 0.4508 | 7.03 | 1.007 |
| 8 (172 cells) | 1 h | 0.1945 | 0.1866 | 0.1824 | 8.35 | 1.004 |
| 9 (997 cells) | 1 h | 0.0588 | 0.0531 | 0.0522 | **8.70** (chosen) | 1.006 |
| 9 | 3 h | 0.1260 | 0.1178 | 0.1156 | 8.70 | 1.004 |

Observed over predicted calls is 0.988-0.993 at every resolution. All three label variants at
resolution 9 also improve on the seasonal baseline (strict 0.0288 vs 0.0339).

### ExtraSensory (inner validation people)

Mean AUPRC over the 10 labels: **likelihood-ratio fusion 0.550, joint model 0.535** (no drop-out).
Learned stacking weights did not improve Cllr (gain -0.006 bits, rule threshold 0.05), so the
engine adds the ratios with equal weight. Per-label results are in the card.

### Route (GeoLife)

- 9,554 trips inside the Beijing road extract from 147 people; map matching matches 99% of fixes
  (median 4.8 m from the matched road).
- **People with at least one routine corridor** (M1 open item): 43 training, 10 validation and 13
  test people; 469 corridors. This sets the size of H4.
- d = 100 m, but the selection rule rests on only 3 corridor-following validation trips.
- **The learned forecast does not beat the distance baseline in development.** In 5-fold
  cross-validation grouped by person within the training people, the plain distance score had
  AUPRC 0.262 (5 min) and 0.350 (10 min); the best learned design (monotone in distance and its
  trend) reached 0.258 and 0.339. On validation people the frozen model has 0.221 vs 0.238 and 0.239
  vs 0.262. H4a and H4b are therefore expected to fail; they will be reported as pre-registered.

### Sound

- All 15 target classes are in YAMNet's class map, but only 8 are labelled in FSD50K (amendment
  v1.1): H2 covers Screaming, Shout, Yell, Crying/sobbing, Gasp, Gunshot/gunfire, Shatter and
  Explosion.
- FSD50K development: 36,796 training clips (1,825 with a target sound) and 4,170 validation clips
  (306 with a target sound).
- Validation clips: AUPRC **0.748 for the expert**, 0.599 for raw YAMNet (same 8 classes) and 0.160
  for loudness; ROC AUC 0.946, 0.908 and 0.671. Cllr 0.472 (after fitting the calibration on these
  same clips, so optimistic; the test uses the evaluation split), minimum Cllr 0.406.
- Operating threshold: frame log-likelihood ratio 1.56, giving 0.98 false alarms per hour on
  32.5 hours of TAU validation audio (11,712 real-device recordings; target 1.0).

### Decision engine (validation replays, *estimated*)

Built from validation data only: 120 everyday sessions (60 hours of TAU outdoor and bus audio)
and 150 timed events (FSD50K validation target sounds spliced into that audio), with GeoLife
validation route evidence and the 2024 place forecast. Replies follow the engine's assumed curve
(no reply data); movement gives no concern evidence (no fall data); assumption A1 applies.

- Two engine faults were found and fixed before tuning. Summing overlapping per-update
  evidence let ordinary audio drive the belief to log-odds near -43, burying events (98% missed);
  accumulated evidence now has a floor of 0. And a stronger case could alert contacts without
  starting the silence clock, which broke property P4 in a generated case; every contact alert
  now also sends the user a check. P1-P9 pass at 2,000 cases each (P3-P5 also at 10,000), and the
  Kotlin port still matches on all 6,463 reference decisions.
- Chosen setting (cost of a missed concern x300, false-alert cost 60, check cost 1, persistence
  threshold 16): **0.55 discreet checks and 0 contact alerts per session-hour** (budget 0.67 and
  0.011), **38% of timed events missed** within 60 s; caught events are caught in the same
  5-second update (90th percentile 5 s).
- Zero contact alerts in 60 hours cannot confirm the 0.011-per-hour budget (the upper 95% bound
  is about 0.05 per hour); the field pilot that would have measured it was withdrawn in v1.3, so it
  stays an estimate.

## Server

Load test on this laptop (Intel i5-11400H, 12 threads) while training ran, 1,000 requests at 50 per
second for a 997-hexagon tile set: p50 6.7 ms, **p95 21.7 ms**, p99 115 ms, no failures. Target: 95%
within 300 ms.

## Waiting on the team

| Item | Why |
| --- | --- |
| Approve [amendment v1.1](protocol/amendment_v1_1.md) and [v1.2](protocol/amendment_v1_2.md) | Required before the affected test splits are opened |
| Commit the frozen code | The opening log records the commit |
| Open each test split, with a named person | SF 2025 (H1), ExtraSensory outer folds (H3, H5), GeoLife test people (H4), FSD50K evaluation (H2), TAU evaluation list |
| KFall access | H6 and timed falls cannot run without it |
| StudentLife or K-EmoPhone access | Response model (O2.3) and H7 replays need real reply delays |
| Firefox on the reference laptop | End-to-end tests of the browser app in a second browser engine (SC8, amendment v1.3); the Chrome runs are done |
| An ethics review of live sessions and help delivery | Both were switched on on 12 Dec 2026 at the team's direction, before approval |
| A native Kannada speaker | The interface's Kannada has not been reviewed by one |
| A phone over HTTPS | Microphone and location need HTTPS off `localhost`; sessions on team phones, screen-off behaviour and long-session monitoring share are not measured |

## Limitations known now

- The road network is today's OpenStreetMap; GeoLife was recorded in 2007-2012.
- Live forecasts pass weather as missing after 31 October 2026 until a weather feed is added.
- The engine's reply curve is an assumption until a response model is fitted.
- Sound frame calibration is fitted on clip labels; checking it needs event-time annotations.
