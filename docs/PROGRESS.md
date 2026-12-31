# VIGILIA progress tracker

Last updated 31 December 2026. Kinds of result: **Reproduced** (run again on this laptop), **Historical** (from
before the raw data was deleted), **Simulated** (made-up journeys or computer voices), **Controlled rehearsal**,
**Real-world** (real people in real use), **Not measured**.

## Completed

- The web app (journeys, help requests, contacts, 3D Bengaluru map with 369 wards, Kannada and English).
- Local voice: Qwen3-4B, faster-whisper, vasista22 Kannada recogniser (experimental), Kokoro, espeak-ng, MMS Kannada (off).
- Objective 1 components: sound, movement, route experts and their reproductions; the blind onset annotation page and
  the onset study pipeline (`onset_study.py`), which refuses to train before enough real data exists.
- Objective 2: four decision systems compared on 62 scripted journeys; the response-aware engine is in the app.
- Bengaluru: OpenStreetMap coverage per ward, OpenCity importers (waiting for files), the results dashboard.
- **31 Dec: Research Mode on the phone** (`/study`): information, consent, anonymous code, sensor checks, GPS
  quality, journey plan with 12 activities and 20 rehearsal scenarios, recording with marks, pause and a stop bar,
  randomised study check-ins with practice levels 3 and 4 (nothing sent), questionnaire, researcher review, export,
  withdrawal. Positions encrypted on the phone and never exported.
- **31 Dec: dataset importer** (`vigilia.data.fieldwork`): checks, exclusions, duplicates, 1-second alignment with
  masks, past-only windows (10/20/30/60 s, horizons 5/10/15/30 s), participant-grouped splits, Parquet, manifest,
  quality report, coverage matrix.
- **31 Dec: study areas** checked against the GBA ward map (`docs/research/collection_plan.md`).

- **31 Dec: first phone test** (vivo V2415, Android 17, Chrome 159, over USB with `adb reverse`): movement 60
  readings per second with gyroscope; GPS ±8 m; the sound model loads and runs on the phone; the screen can be kept
  on. The whole site works on the phone: sign-up and local verification, setup, assistant (Qwen3 on the laptop),
  journey planning, a live practice journey, Insights, the map and the connection check. Found: the first GPS fixes
  jumped (6.5 km/h, 40 m) while the phone lay still (fixed the same day: GPS wobble is no longer movement; rechecked on
  the phone, 0 km/h and no metres over 100 s); a question typed in Kannada was answered in English while the
  interface was in English; "the next minute" still needed positions after 90 s standing still; no walking route
  when the start is outside the city map; a tap on a top-bar link ended a journey without asking (fixed the same day:
  while a journey runs, a link that would leave the page asks first, and Back gets the browser's "Leave site?").
  A question typed in Kannada on an English page was answered in English; now the reply, its card and its buttons
  are in Kannada (from the existing dictionary, not yet reviewed; text without an entry stays English), and it is
  not read aloud because the voice speaks English only.
  "The next minute" still said "Needs one minute of positions" after 90 s standing still. The forecast starts its
  minute again after any 20 s without a position (as in training, kept), and the note hid that; it now says so.
  Measured on the phone the same day: during a journey, lying still and untouched for 2 minutes, 134 positions came
  at most 4.8 s apart (accuracy 3-33 m) and the next minute showed "Still standing". Positions stop only when Chrome
  leaves the screen (seen once at 85 s when the screen timed out outside a journey). The earlier wait most likely
  came from the screen or Chrome leaving the foreground during that test. The sound level could not be measured because a phone call held the
  microphone.

## Current work

- Done 31 Dec: the mini-project report and the 12-slide presentation in the college templates, as PPTX/DOCX and PDF
  (kept outside Git, in `deliverables/`; no LibreOffice needed).

## Remaining work

| Item | Waits for |
| --- | --- |
| Repeat the `/study` sound check and walk a real journey outdoors | You: a phone that is not on a call, a short walk |
| Engineering pilot (5 to 10 volunteers) | College approval, volunteers |
| Train logistic / LightGBM / GRU / TCN fusion on real journeys | 10 participants, 30 agreed onsets, 5 hours |
| Objective 2 models on real check-in data (LR, LightGBM, survival, cost-sensitive) | Real check-ins from the pilot |
| Movement 1D CNN / CNN-LSTM / TCN on WISDM | Done 30 Dec: logistic 0.987 stays (CNN 0.983, CNN-LSTM 0.984) |
| PANNs / AST sound comparison | Your yes to download (PANNs CNN14 about 330 MB); AST needs more than 4 GB to train |
| Optuna search | Your yes to install `optuna` (about 1 MB); useful only once real data exists |
| Android companion app for background recording | Only if the phone test shows the browser is not enough |
| OpenCity streetlights, crime totals, police stations | You: pass the human check and download the files |

## Blocked dependencies

- College research approval (human-subject data).
- Indic Parler-TTS: your Hugging Face sign-in.
- OpenCity files: a human check on the site.
- Antigravity's agent runs on Google Gemini in the cloud, which the project rules forbid; Antigravity is used as an
  editor only, and no project data is given to it.

## Actions for you

1. Ask the college (guide or HoD) for research approval and a reference number.
2. Connect an Android phone by USB and try `/study` (steps in `docs/research/data_collection_guide.md`).
3. Fill in the names, USNs, guide and department in the report and slides (placeholders are marked).
4. Decide on the downloads above.

## Actual experimental results

See `deliverables/VIGILIA_Experimental_Results.md` (not in Git) and `RESULTS.md`. Nothing from real participants yet.
