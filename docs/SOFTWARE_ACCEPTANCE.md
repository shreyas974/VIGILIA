# Local research release acceptance — updated 1 December 2026

## Decision
**Usable local research explorer and simulator; not a production personal-safety service.** The broader VIGILIA 2.0 production vision is not complete. The distinction is intentional: no unsupported protection, sensing, routing or delivery is presented as working.

## Verified software
- Full regression suite: **236 passed**, one Starlette/httpx deprecation warning, 128.05 seconds. This includes server, data processing, model utilities, engine properties and browser conformance tests. It does not retrain every model or recreate human-participant evidence.
- After evidence metadata changes: **12 affected tests passed**. Repository-wide strict mypy: **128 source files clean**. Ruff source/test checks passed.
- Frozen-result arithmetic audit: H1, H2, H3, TAU exposure and preserved negative results all pass. SHA-256 fingerprints recorded in results/evidence_audit_2026_11_29.json.
- API smoke: 20 sequential localhost requests using the real SF snapshot; 20 HTTP 200 responses, median 5.20 ms and sample p95 6.34 ms. This is not a throughput or browser Web Vitals benchmark.
- Browser checks: real 997-cell rendering, zoom changes viewBox, snapshot selection, explicit Karnataka download-blocked state, L0 simulator output, human-confirmed L4 preview without dispatch, simulator reset, private plan review/clear, privacy page.
- Responsive screenshots captured at 320, 375, 390, 430, 768, 1024, 1280, 1440 and 1920 pixels wide. Independent design review and correction outcomes are recorded separately. These captures are not a WCAG certification.

## Where to open
Run `uv run python -m vigilia.server.local --port 8010` from this folder. Open http://127.0.0.1:8010/start. Research map: /explore. This launcher uses a temporary in-memory operational database; it does not modify the original operational database. Forecast/model/result files are read from the project. The server must remain running.

## Explicit release blockers
1. Karnataka CSV retrieval is blocked; the import adapter has schema/consistency tests but is not yet exercised on the real file. No local training or forecast is claimed.
2. Real synchronized incident data, real response delays and consented usability evidence are absent. Strong original objective achievement is not demonstrated.
3. Browser audio inference, live sensing, multi-user identity/authorization, notification delivery and actual routing are not implemented.
4. Public deployment, cloud billing and real notifications remain unauthorized. Ethics review and jurisdiction-specific operational review are required for wider use.
5. PostgreSQL/PostGIS migration and production deployment stack are deferred. The current source/files/SQLite arrangement is a local architecture decision, not enterprise readiness.
6. Dependency advisory scan, independent penetration test, production backup restoration and native Windows verification remain outstanding. CI configuration alone is not evidence they passed.
7. Core Web Vitals and prolonged low-end-device usage are not measured. The local API timing does not substitute for them.

No new scientific results are inferred from the simulator or synthetic test fixtures. Existing model checkpoints, datasets, test splits and negative results are preserved. No commit or public deployment was made in this upgrade.

## Final interface pass
Final affected Python tests: 12 passed; JavaScript view-model tests: 3 passed; syntax, Ruff, strict mypy (128 files), and diff whitespace checks passed. The earlier full 236-test run remains the full regression evidence.

The independent design reviewer confirmed the archive year and desktop corrections, but requested more tide visibility at 320px. A subsequent 160px narrow-phone map and relocated cell count expose the tide curve and selected marker in the 320×900 capture; this final correction was visually checked by the implementer. Do not describe that last correction as independently approved unless a final reviewer disposition is recorded. Nine responsive widths were captured, with final 320/390/1440 captures refreshed.

The final detector reports advisory typography differences in the preserved standalone dashboard relative to the expanded-app design document; these are retained, not silently called clean. Its linked-stylesheet resolver cannot map /assets/app.css to web/src/app.css, so detector coverage is incomplete even though the stylesheet was also supplied directly. This is not an accessibility certification.

## 1 December completion checks
Full current regression: **238 passed**, 0 skipped, zero failures/errors in 241.63 seconds. XML and console log are retained in `docs/results/software_regression_2026_12_01.*`. The browser tests are invoked by the Python regression too.

The prior interrupted runs are not counted as successes. Default 2,000-example safety properties were retained; the run used low priority and two BLAS/OpenMP threads. Lint, formatting (123 files), strict mypy (128 sources), diff whitespace and frozen-result arithmetic checks passed. No held-out model training or evaluation was repeated.

Everyday-use changes: /start is now the default entry point, /dashboard remains the standalone research view; planning supports validation, opt-in unencrypted local save/restore/delete and manual copy/text download. Settings and privacy controls reflect the actual storage. No tracking, timer, reminder or automatic messaging is implemented.

Independent source review cleared four findings after correction: failed deletion warnings, saving-on-review clarity, mobile action button sizing and focus handoff. Implementer browser checks verified invalid-input focus, Kannada save/reload, deletion/reload, narrow-phone review focus and actual clipboard copying of test-only text. At 320px all four plan buttons measured 44px tall and 281px wide, with document scrollWidth 305px. This is not a user study or comprehensive assistive-technology audit. Text download is implemented; the browser download flow was not independently tested.

The H1 API and judge report now state the historical OSM snapshot and archived weather availability limitations. Preserve the original retrospective result; a future as-of-time prospective evaluation is required. No 100/100 product or research score is claimed. See QUALITY_BENCHMARK.md for unmet gates.

## 8 December completion: browser monitoring session (W2-W6)
**Decision unchanged: a usable local research release, not a personal-safety service.** The browser web app of the software plan is now built: `/app` runs monitoring sessions with the decision engine, the frozen sound expert and the route expert in the browser, and `/app/contacts` manages trusted contacts. Alerts are recorded in pilot mode and never delivered; the 112 dialler button needs the person to press call.

Verified:
- Sound in plain JavaScript reproduces TensorFlow and NumPy on fixed signals (largest frame-LLR difference 8.1e-5); the route expert reproduces the frozen LightGBM model within 1e-9; the session controller, place lookup, resampler and corridor storage have Node tests.
- Server: session pages, an allowlist for model files, and a Permissions-Policy that lets only `/app` ask for the microphone, location and motion (`tests/test_session_app.py`).
- Headless Chrome 156 with a fake microphone and emulated route: a synthetic-audio run in `pytest`, and three development-audio sessions recorded in `results/browser_e2e_2026_12_08.json` (monitoring 100%, engine 0.5 ms per update, sound 92 ms per frame at the 95th percentile in a worker). The full figures and the unmet per-update compute target are in [software_plan.md](software_plan.md#measured-on-the-reference-laptop-8-december-2026).
- Full regression on 8 Dec: **243 passed** in 160.5 s (log and XML in `results/software_regression_2026_12_08.*`).
- In-app browser checks: check, OK reply, SOS, confirmation (L4), contact invitation and acceptance, alert recorded in pilot mode, decision upload, and the microphone-denied path.

Still not done (unchanged blockers plus):
1. Firefox (second browser engine of SC8) is not installed; phones over HTTPS, screen-off behaviour and long sessions are not measured.
2. Location sharing and alert delivery are not built; contacts have no expiry or revocation.
3. The browser corridor is one remembered trip line, not map-matched road edges; the route expert still did not beat the distance baseline (H4).
4. With fewer than two sensors on, the frozen engine asks a discreet check about every 10 minutes; this is the tuned behaviour, not changed.
