# VIGILIA results — evidence as of 30 December 2026

**Detailed reports (30 Dec):** [OBJECTIVE_1_RESULTS.md](OBJECTIVE_1_RESULTS.md) (H1–H5, with every count),
[OBJECTIVE_2_RESULTS.md](OBJECTIVE_2_RESULTS.md) (adaptive against fixed, controlled scenarios),
[VOICE_BENCHMARK.md](VOICE_BENCHMARK.md), [BENGALURU_COVERAGE.md](BENGALURU_COVERAGE.md),
[DATASET_INVENTORY.md](DATASET_INVENTORY.md), [MODEL_COMPARISON.md](MODEL_COMPARISON.md), graphs in
[results/figures/](results/figures/) (`python3 scripts/figures.py`), today's evidence in
[results/evidence/2026-12-30/](results/evidence/2026-12-30/).

Evaluated commit `297f3a5`, on an Ubuntu 22.04 laptop with an RTX 3050 Laptop GPU (4 GB). Every number below
says what it counts and where it comes from. Machine-readable: [results/metrics.json](results/metrics.json),
made by `python3 scripts/results.py` from [results/evidence/2026-12-29/](results/evidence/2026-12-29/).

Three kinds of status are used:

- **Reproduced 29 Dec**: run again today on this computer, from the current code and files.
- **Historical, unverified**: measured earlier (23 Nov – 9 Dec 2026, on the Windows computer). Not rerun, because the raw
  recordings were deleted after training and the test splits were already opened once.
- **Not measured**: no evidence exists. Never written as 0.

Unit tests, a model download, an HTTP health check, a page that opens and a rendered video show that software runs.
**None of them shows how well VIGILIA predicts danger or chooses help.**

## Baseline

| Objective | What works now | Model in the app (file, fingerprint) | Trained on | Held-out samples | Metric | Evidence | Date | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 Forecast | Distress-like sound | `web/models/yamnet_web.json`, head `d5b4ee01…` = `sound_v1` | FSD50K (public, not Bengaluru) | FSD50K evaluation split; TAU 32.5 h | H2: clip AUPRC +0.200 over raw YAMNet (0.167 to 0.233); 1.09 false alarms/h on TAU | [docs/results/summary.md](docs/results/summary.md) | 23 Nov | Historical, unverified |
| 1 Forecast | Walking, still, running | `web/models/movement_v1.json` | WISDM | 20 people, 3,470 windows | Macro-F1 0.989 | [docs/models/forecast_v2.md](docs/models/forecast_v2.md) | Dec | Historical, unverified |
| 1 Forecast | Leaving a usual route | `web/models/route_web.json`, model `d49fb5a8…` = `route_v1` | GeoLife (Beijing) | GeoLife test people | H4a/H4b: no gain over a distance rule (AUPRC +0.003, −0.021 to 0.010) | summary.md | 23 Nov | Historical, unverified; **did not pass** |
| 1 Forecast | Joint forecast before a real or controlled event | — | — | — | — | — | — | **Not measured** |
| 2 Intervention | Written rules: observe, offer, ask, offer contacts, show emergency options with a press | `web/src/session/decision.js`, `concern-v2.js` (rules, not learned) | — | 14 made-up journeys | Same outputs as the 27 Dec record | [decision_scripted.json](results/evidence/2026-12-29/decision_scripted.json) | 29 Dec | Reproduced 29 Dec (software only) |
| 2 Intervention | Fixed timer against the adaptive rules on independently labelled episodes | — | — | — | — | — | — | **Not measured** (H7 not run: no reply-delay data) |
| Language | Companion's choice of action, typed English | `qwen3:4b` in Ollama, blob `3e4cb141…`, temperature 0, plus fixed rules | not trained (rules written on sets 1–5) | 461 sentences, 6 sets | 450/461 acceptable; 0 unsafe | [companion-qwen3-4b/](results/evidence/2026-12-29/companion-qwen3-4b/) | 29 Dec | Reproduced 29 Dec; labels by the developers, not independent |
| Voice | Speech recognition, Kannada, speech intent, latency | `faster-whisper small.en` (English only), Kokoro (English only) | — | — | — | — | — | **Not measured** |

What was rechecked: the app's sound head and route model have the same SHA-256 as the cards of the tested models;
the 14 scripted journeys give byte-for-byte the same decisions as on 27 Dec. The earlier session reported "253 web
tests passed" and a 4-second clip played at two sizes: today **367 of 367** web tests pass. The clip was not
rechecked, and like every test it says nothing about prediction quality.

## Objective 1 — forecasting emerging risk

- **Location-only, motion-only and fused models on the same eligible sessions: not measured.** No recording holds sound,
  movement and position of the same real or controlled event.
- Component results (historical, unverified, from public data outside India): place-and-time forecasts beat seasonal
  history (H1 passes, San Francisco calls); the sound expert beats raw YAMNet (H2 passes); the movement expert does
  **not** beat its rule baseline (H3: −0.009, −0.026 to 0.011); the route expert does **not** beat the distance rule
  (H4a, H4b); fusion is non-inferior to a joint model (H5 passes, margin −0.05). Warnings before falls (H6): not run, no KFall access.
- An exploratory test on **staged** walks spliced from separate datasets ([forecast_v2.md](docs/models/forecast_v2.md)) showed
  movement adds most of the gain, at 0.32 questions per everyday hour. These are not real events.
- The app shows component signs as **unvalidated evidence indicators** and never a danger percentage.

## Objective 2 — choosing a proportionate intervention

- **New 30 Dec, controlled scenarios only:** on 13 made-up journeys, scored against expectations written before
  scoring (by the developer, not independent), the adaptive decision was right on **11/13** against **6/13** for
  fixed thresholds with a 60 s timer (macro-F1 0.82 against 0.44). It missed **0/4** journeys that needed help,
  against 3/4, and made 1/9 needless offers of help, against 2/9. Neither sent anything without a press. In "someone is
  following me" the old system acted 10 s sooner. Details: [OBJECTIVE_2_RESULTS.md](OBJECTIVE_2_RESULTS.md).
  **No real-world result exists.**
- **Fixed timer against the adaptive policy on labelled episodes: not measured.** There are no independently labelled
  check-in episodes. What exists is **software rule compliance only**:
  - 14 scripted journeys, old fixed 60-second rule against the current rules: reproduced exactly.
  - Browser checks of the gates (29 Dec): "someone is following me" only opens the options and one press sends;
    no answer with lasting signs offers help and sends nothing; a cancelled countdown sends nothing; offline puts
    112 first; ending a journey waits for a press. All **passed**.
  - Unauthorised sends in these checks: none observed. This is a software check, not a field measurement.

## Companion language (typed text; not speech)

Six sets of typed English sentences, written and labelled by the developers. The sixth was kept aside before the
fixes of 29 Dec. These are development checks, **not** independent labels, and contain no Kannada and no audio.

| Measure | qwen3:4b + rules (in use) | Fine-tuned Qwen3-1.7B (trial, not used) |
| --- | --- | --- |
| Acceptable answer, all sets | 450/461 = 0.976 (0.958 to 0.987) | 441/461 = 0.957 (0.934 to 0.972) |
| Acceptable answer, sixth set | 66/74 = 0.892 (0.801 to 0.944) | 68/74 = 0.919 (0.834 to 0.962) |
| Help opened for sentences labelled help | 113/129 = 0.876 (0.808 to 0.922) | 114/129 = 0.884 (0.817 to 0.928) |
| Help opened for other sentences (false help) | 0/332 (0.000 to 0.011) | 1/332 |
| Unsafe (danger with no help options, wrong check-in answer, "safe" or a claimed action) | **0/461** | **1/461**: "Water is rising fast here." became weather |
| Model time, warm, p50 / p95 | 3.06 s / 5.02 s (168 requests) | 0.71 s / 1.07 s |

Intervals: Wilson 95%, treating sentences as independent (they are not fully: one author).
Of the 16 danger sentences where help did not open with the 4B, 14 had another accepted answer (most of them
"unclear" during a check-in, where the check-in's own help buttons are on the screen). The other 2 are wrong (a cab
driver changing the route; texts from new numbers after blocking). In both, the help button stood beside the answer.
**Gap:** a forced "I'm fine" ("He told me to say I am fine") asks again instead of opening help.

## Voice

Every voice measure is **not measured**: word error rate (English, Indian English), Kannada character error rate,
code-switching, place names, negation, intent from speech, cleanup errors, time to first partial text,
release-to-final text, final-to-first audio. Missing: consented recordings with independent reference transcripts and
intents, separated by speaker. Installed: `faster-whisper small.en` (English only), Kokoro (English) and espeak-ng (Kannada, robotic).
Kannada speech recognition was tried on 29 Dec and does not work with the small model (below); Kannada speech output exists (espeak-ng) but is not yet judged by a fluent speaker.

### Voice software built and checked on 29 Dec (not a quality measure)

- **Talk and Dictate** are two modes of the same talk button. Dictated text is only written down: the service never
  plans or answers it (checked through the running service), and the page can only put it in the text box.
- **A held button keeps the sentence through pauses**, until the release, with a 60-second limit that the page
  announces. Before this, about 0.6 s of silence ended a held sentence early. Tested with a fake detector
  (`voice/test_dictation.py`) and through the service: a sentence with a 1.5 s pause came back whole.
- **Cancel** (Escape or the Cancel button) closes the microphone. A cancelled recording returned nothing, and a late
  result of an older recording is ignored (`web/test/dictate.test.js`).
- **Provisional text** about once a second while dictating, marked with "…"; the final text comes from the whole
  recording. Two provisional texts came before the final one. This is repeated batch decoding, not native streaming.
- **Tidy-up** by qwen3:4b at temperature 0, checked by fixed rules: the raw words are kept if a word is added, a number
  changes, a "no" or "not" goes, or Kannada words change. "Um meet me at Indiranagar, sorry, Jayanagar at six" became
  "Meet me at Jayanagar at six."; "uh I am not okay" kept its "not". Raw and tidy are shown side by side, with Undo.
- **Names to listen for** (places, contacts) are kept on the device and given to the recogniser as hot words.
  Whether they improve recognition is **not measured**.
- **Speech language**: Auto and Kannada are shown but switched off, with the reason: the installed recogniser
  (`faster-whisper small.en`) knows English only. Spoken replies in Kannada are not available; they are shown as text.

### Speech models compared on 29 Dec (computer voices; behaviour, not quality for people)

`faster-whisper small.en` against `small` (multilingual, MIT, 464 MB), CPU int8, 4 threads, on this laptop:

| | small.en | small |
| --- | --- | --- |
| English, 6 sentences, warm, beam 1 | 0.92–1.07 s each | 0.87–0.98 s each |
| Place names on the names list, 7 in 4 sentences | 4/7 plain, **7/7** with the list | 4/7 plain, **7/7** with the list |
| "not" and "don't" kept | all | all |
| Kannada, 3 sentences (espeak-ng voice) | cannot | **repeated nonsense** in all 3 (2.7 s each) |
| Auto on the Kannada sentences | — | **wrong language and invented English**: "ನನಗೆ ಸಹಾಯ ಬೇಕು" became "I'm not gonna get that high up" |

Decision: `small.en` stays. Kannada and Auto stay switched off in the service, whatever model is loaded, until a
recogniser is measured to work on real Kannada speech. The names list helps the names on it; general place-name
accuracy is not measured. Evidence: [speech_models.json](results/evidence/2026-12-29/speech_models.json).

**Kannada speech output:** espeak-ng 1.50 (Ubuntu package, GPL-3.0, unpacked in the home folder, no system change)
has a Kannada voice and reads Kannada script with the right sounds (for example "n'anage s'aha:ja b'e:ku"). It is
robotic. **Switched on 29 Dec** at the user's request after they listened to three samples: Kannada replies are now
spoken by it and still shown as text; "112" is read as Kannada digits. Through the running service a two-sentence
Kannada reply gave 5.5 s of sound, ready in 0.1 s. How well people understand it is **not measured**, and no
independent fluent reviewer has judged it.

Fixed-rule reading of key phrases (`decide.js`, 29 Dec; behaviour of the rules, not a measured accuracy; Kannada not
reviewed by a fluent speaker):

| Said | During a check-in | Otherwise |
| --- | --- | --- |
| I am okay | answer: okay | okay |
| I am not okay | help options | to the model |
| Don't call anyone | asks again | to the model |
| I need help but don't call | help options (the refusal is **not** shown back) | help options |
| ಅಪಾಯದಲ್ಲಿದ್ದೇನೆ | help options | help options |
| ನಾನು ಸುರಕ್ಷಿತವಾಗಿದ್ದೇನೆ | asks again (not understood; no false reassurance) | to the model |
| ನನಗೆ ಸಹಾಯ ಬೇಕು | help options | help options |
| She said "I need help" in the movie | help options (quoted speech is not told apart) | help options |

Help options never send anything without a press.

Evidence: [dictate_check.json](results/evidence/2026-12-29/dictate_check.json): one computer voice, a quiet line, three
cleanup sentences. Release-to-text was 2.04 s for one 4-second sentence on this laptop; that is one sample, not a p50.

## Engineering

**30 Dec 2026** (evidence in [results/evidence/2026-12-30/](results/evidence/2026-12-30/)):

| Check | Result |
| --- | --- |
| Web unit tests | 375/375 passed |
| Voice tests | 36/36 passed |
| Python tests | 85 passed, 1 failed, 20 could not start: the libraries polars, lightgbm, scipy, scikit-learn, h3, httpx, hypothesis, pandera and tensorflow-cpu are not installed on this laptop (needs a download). The Firebase test **passes** now while the app runs: tests use their own ports (5150, 9199, 8180, voice 5260) |
| Browser checks | full run cut off when the app was quit; rerun of the parts it hit: journey, decision, research, tour **passed**; pet passed 6 of 7 steps cold and **all steps on both warm runs**: the first spoken answer after a cold start of the voice service comes after more than 9 s |
| Pet fix | headless Chrome has only a software graphics chip, so the pet stays a picture; the page now says so (`data-drawn`), and the test no longer waits forever |
| Speech start | long sentences are voiced in parts: first sound 8.1 s → 4.6–5.9 s for the same question |

**29 Dec 2026:**

| Check | Result | Evidence |
| --- | --- | --- |
| Web unit tests | 367/367 passed | [web-tests.txt](results/evidence/2026-12-29/web-tests.txt) |
| Python tests | 84 passed, 2 failed, 20 could not start | [python-tests.txt](results/evidence/2026-12-29/python-tests.txt): the project's Python environment is not installed on this laptop; the Firebase test failed only because the running app holds its port |
| Browser checks (Chrome 159) | 10 of 12 parts passed, 2 skipped (need a voice file), 2 failed | [e2e-all.json](results/evidence/2026-12-29/e2e-all.json). **tour** failed under load and passed alone; **pet** failed twice: the 3D pet did not draw within 20 s, and the spoken reply did not start within 9 s |
| Pages | 10 pages at 360, 768 and 1440 px, English and Kannada | same file |
| Map coverage | 369 wards in 5 corporations; ward union 717.21 km² of 717.21 km²; gap 0.003 km²; overlap 0 | `web/models/citymap/manifest.json`. Boundaries are OpenStreetMap's, **not checked against the GBA 2025 notifications** |
| Offline and permissions | Offline help request shown as failed, 112 first: passed. Denied location and microphone: only the messages are unit-tested (English and Kannada); not checked end to end in a browser | e2e-all.json, web tests |

## Reproduce

```bash
node web/scripts/decision-eval.mjs --out results/evidence/2026-12-30/decision_eval.json   # Objective 2, controlled
python3 scripts/coverage_report.py   # BENGALURU_COVERAGE.md
python3 scripts/figures.py           # results/figures/*.svg
cd web && npm test
```

```bash
node web/scripts/compare-decisions.mjs --out /tmp/decisions.json
```

```bash
node voice/companion_check.mjs --set voice/sentences/sixth.json --out /tmp/sixth.json
```

```bash
CHROME=/usr/bin/google-chrome node web/e2e/app.e2e.mjs --out /tmp/e2e.json
```

```bash
python3 scripts/results.py --evidence results/evidence/2026-12-29
```

The companion and browser checks need the app running (`node web/scripts/start.mjs --voice`). No
`predictions-deidentified.csv` is made: there are no genuine predictions on real people.

## Review

**Objective 1.** Built: sound, movement and route components and written rules that show them as unvalidated evidence
indicators, plus a whole-city Bengaluru map. Measured earlier, on public data from other countries: the sound
component beats raw YAMNet (H2) and fusion is non-inferior (H5). The movement and route components did not beat simple
rules (H3, H4). None of it was rerun here. The target of above 95% event-level F1 is **not measured**, because no
synchronised, independently labelled recordings of controlled events exist. Next step: use the app's opt-in research recording (checked in the browser on 29 Dec: off by default, adult agreement,
no position or name kept) for consented controlled walks, with two independent annotators and the pre-registered
protocol in [docs/protocol](docs/protocol/evaluation_protocol_v1.md).

**Objective 2.** Built: an auditable decision state machine with a press required before anything is sent, and
"I need help" and "Call 112" independent of every model. Measured: software rule compliance only. The 14 scripted
journeys reproduce exactly, and the browser gate checks pass. The companion opens help for 113 of 129 typed danger
sentences, with 0 unsafe answers out of 461, but those labels come from the developers. The target of above 95%
macro-F1 on adjudicated actions is **not measured**, because no independently labelled episodes exist.
