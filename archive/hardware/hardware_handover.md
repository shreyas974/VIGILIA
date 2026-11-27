# Hardware phase: handover from the software phase

Everything below is ready to use on a phone or server. Numbers marked *estimated* come from
replays, not from phones; the field pilot measures them.

## What the phone runs, every 5 seconds

| Part | Ready artefact | Phone work still to do |
| --- | --- | --- |
| Decision engine and safety guard | `engine-kotlin/` (Kotlin library, matches Python on 6,463 reference decisions to 7e-15) | Add as an Android module; feed one `Update` every 5 s |
| Engine settings | `data/processed/phone/phone_config.json`, field `engine` (tuned costs, persistence threshold 16, level thresholds) | Load at start; do not edit on the phone |
| Sound expert | `data/processed/phone/sound.tflite` (YAMNet + head, 13.9 MB; logits within 0.0013 of desktop) | Microphone at 16 kHz mono; log-mel patches 0.96 s every 0.48 s (port `src/vigilia/third_party/yamnet/features.py`); smooth 3 frames; LLR = logit(Platt(logit)) - logit(prior); report the highest frame LLR of each 5 s |
| Place prior | Server `GET /v1/place/tiles/latest` (whole city; the phone looks up its own hexagon so its location never leaves the phone) | H3 lookup on the phone (resolution 9) |
| Route expert | Corridor and departure logic in `src/vigilia/route/` (model frozen; it did not beat the distance score in tests) | Corridors built from the person's own earlier trips, on the phone only; start with the distance-to-corridor score |
| Movement | No concern model yet (no fall data) | Report the movement channel as available with no evidence until KFall access arrives |
| Contacts and alerts | Server `/v1/contacts/*`, `/v1/alerts` (log only in pilot mode, ADR-0002) | Companion-app invitation flow; push delivery (Firebase) is not built |

## Targets to measure on phones (protocol v1, section 11)

| Target | Value |
| --- | --- |
| Compute per 5-second update | 95th percentile at most 100 ms on the reference mid-range phone |
| Battery | At most 8 percentage points of a full charge per session-hour above idle |
| Monitoring active (SC8) | At least 95% of session time |
| End to end (SC8) | All flows pass on at least 2 phone models |
| Burden in the field (SC6) | At most 2 checks per 3-hour user-day, at most 1 contact alert per user-month |

Name the reference mid-range phone and the second test phone, with Android versions, before
starting (protocol open item). Mobile tests are explored on the device first and then written as
code with explicit waits.

## Server

```bash
VIGILIA_API_KEY=... uv run uvicorn vigilia.server.app:app --port 8000
uv run python -m vigilia.server.forecast --horizon 1        # hourly, after the recorder runs
uv run python -m vigilia.data.recorder                      # every 10 minutes (deploy/systemd/)
```

The live forward test (T2) needs the recorder running continuously for at least 28 days, and the
daily hash chain of forecasts pushed to a remote repository (none is set up yet).

## Known limits carried into the hardware phase

- Reply delays use an assumed curve until StudentLife or K-EmoPhone data is available (H7 waits).
- No fall detection until KFall access is granted (H6 waits).
- Live place forecasts treat weather as missing after 31 October 2026 until a weather feed is added.
- Only 8 of the 15 target sounds were testable (FSD50K labels); the other 7 are untested.
