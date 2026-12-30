# Objective 1 study: does the forecast warn before a sign begins?

Written 30 December 2026. **No data has been collected yet. Nothing here is a result.**

## The question

Before a sign begins (a run, a stop, a detour, no answer), does VIGILIA's forecast warn early enough to help?
How many minutes ahead, and how often does it warn for nothing?

The 98.7% movement result (WISDM) stays the historical benchmark. It measures what someone is doing *now*, not
what happens *next*, so it cannot answer this question.

## Who and what

- **Who:** adult volunteers who switch on Settings → Research themselves. They get a random code (`p-…`), never
  their name. They can withdraw and delete everything on their phone at any time.
- **Journeys:**
  - **Ordinary walks:** nothing is staged.
  - **Rehearsals:** one safe, planned sign, written down *before* the journey starts (`study.js` `plan`):
    - a short run (for example to catch a bus);
    - a planned stop of a few minutes;
    - a planned detour;
    - not answering a check-in for a while.
- **Never:**
  - staged danger, other people acting, or real requests for help;
  - recordings of bystanders. No sound is stored, only the sound model's score, every 5 s.

## What is kept, every 5 seconds

Kept by `web/src/session/collect.js`, on the phone only, until the volunteer downloads it:

| Field | Meaning |
| --- | --- |
| `t` | seconds since the start; the clock everything is lined up on (`startedAt` + `t`) |
| `movement` | still, walking or running, from the motion model |
| `speed` | metres per second, from location |
| `routeM` | metres from the chosen route |
| `sound` | sound model score (log likelihood ratio); never the sound |
| `gpsM` | how precise the location was, in metres; **never the location** |
| `dark` | after dark or not |
| `missing` | sensors that gave no reading in this row |
| `checkIns` and `decisions` | each check-in and the time of each answer, cancellation and level change |

- **Missing readings stay missing.** A gap is never filled with a zero, and a gap is not a sign. Annotators see
  gaps as grey bands. The pipeline keeps them as NaN, plus a missing-sensor feature.
- **Not kept:** position, address, sound, words or names.

## Ground truth: blind, by two annotators

1. The study lead makes blinded copies of the downloads:
   `python -m vigilia.forecast.onset_study --journeys DOWNLOADS --blind-to BLINDED`.
   The copies have no participant code, levels, check-ins, signs, states or decisions.
2. Two annotators (codes `a-01`, `a-02`) each open every blinded file on `/annotate`. They mark the second each
   sign began, and its kind, or tick "No sign in this journey". Everything stays in their browser.
3. **An onset counts only when both annotators marked the same kind within 15 seconds** (`agreeOnsets`, and
   `ground_truth` in Python). The time is their mean. Disagreements are counted and left out.

**Known limit:** annotators see the written plan, including the planned minute of a rehearsal. The onset time must
still come from the signals, because the plan gives only the minute.

## Analysis (`src/vigilia/forecast/onset_study.py`)

- **Label:** "a sign begins within the next H seconds" (H = 120 s by default). The minute during and after a sign
  is left out.
- **Features:** the last 60 s only, never the future (tested). For speed, route distance, sound and GPS precision:
  the last value, mean, spread, minimum, maximum and change. Also the share of each movement, the missing share of
  each sensor, darkness and time since the start.
- **Splits:** by participant. No person is ever in training and testing at once.
- **Models:**
  - logistic regression (missing values marked, not silently filled);
  - LightGBM (keeps NaN);
  - GRU and temporal CNN (`onset_networks.py`, PyTorch).
- **Scores:**
  - lead time (p50, minimum, maximum);
  - event-level precision, recall and F1;
  - false alarms per hour;
  - AUPRC per row;
  - calibration (Brier score, ECE).

## When training is allowed

`readiness` must say ready:
- **10 participants**;
- **30 agreed onsets**;
- **5 hours** of journeys.

Until then, the command writes a report saying what is missing and trains nothing (tested). The numbers are a
minimum for a first estimate, not a power calculation.

## Kept apart

- **Simulated demos are never loaded.** A record must say it came from live sensors.
- Simulated scores stay in `decision-eval` and on the dashboard as **Simulated**, never pooled with real ones.
