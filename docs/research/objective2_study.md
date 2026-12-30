# Objective 2: real-world study protocol (draft, 30 December 2026)

**Status:** the tools are built and tested. **No real journey has been recorded yet**, so every real-world
result for Objective 2 is "Not measured".

## Who and what

- **Volunteers:** only adults who switch on Settings, Research themselves (`web/src/session/collect.js`). They can
  withdraw at any time, and their records stay in their own browser.
- **Leaving the browser:** a record leaves only if the volunteer downloads it and hands it over in person.
- **Never kept:** sound, words, positions and addresses.
- **Kept every 5 seconds:**
  - movement (still, walking or running);
  - speed;
  - distance from the chosen route;
  - the sound model's score;
  - signal quality.
- **Kept per journey (`decisions`, schema `vigilia-journey-2`, `web/src/research/study.js`):**
  - each check-in: when it was sent, when it was delivered, and how and when it was answered (response time);
  - cancellations;
  - the person's own requests for help;
  - requests sent;
  - level changes;
  - certainty and signal quality over time;
  - update latency (p50 and p95).

## Journeys

- **Ordinary:** daily travel, with nothing staged.
- **Rehearsal:** one safe, staged sign from a fixed list. The options are:
  - a short run, for example to a bus;
  - a planned stop;
  - a planned detour;
  - not answering a check-in for a while (the phone stays with the volunteer).

  The rule for rehearsals:
  - The sign and its minute are written down **before** the journey starts (`plan()`), and cannot be changed later.
  - A rehearsal never involves real danger or another person, and no request goes to a real contact during one.
  - **The rehearsal screen** is in Settings → Research (built 30 Dec 2026, English and Kannada). A plan counts only
    for a journey that started after it was written, and only once (`collect.js` `nextPlan`, tested).

## Ground truth comes from people, not from VIGILIA

1. **Blinding:** `blind(record)` removes everything VIGILIA decided: levels, check-ins, signs, states and the
   check-in answers.
2. **Labelling:** two annotators (codes `a-01`, `a-02`, never names) each label every journey as `none`,
   `check` or `offer`, giving the time and a reason. They do this on the annotation page (`/annotate`), which
   opens only blinded files. The same page records sign onsets for Objective 1. Blinded copies are made with
   `python -m vigilia.forecast.onset_study --journeys DOWNLOADS --blind-to BLINDED`.
3. **Agreement:** `agree()` reports Cohen's kappa. Only journeys where both annotators agree are scored, and
   disagreements are reported separately.
4. **Scoring:** `score()` gives macro-F1, accuracy, missed assistance, unnecessary escalation and unneeded checks.
   False alarms per user-day come from the unneeded checks and the number of days recorded.

## The four systems

| System | Where it lives |
|---|---|
| Fixed threshold | `web/src/session/fixed-threshold.js` |
| Fixed timer | `web/src/session/intervention.js` |
| Existing adaptive | `web/src/session/decision.js` |
| Response-aware adaptive | `web/src/session/response-aware.js`; used on the journey page since 30 Dec 2026 |

- **What a real record can score directly:** only the system that ran on that journey.
- **What replaying would need:** scoring the other three systems needs the sensor rows replayed through each of them.
- **Replay (built 30 Dec 2026):** `node web/scripts/replay-score.mjs --journeys DIR --annotations DIR`.
  - It replays all four systems (and the candidate below) over the kept sensor rows.
  - It scores them against the agreed blind labels, next to "live": what the app really did.
  - It compares nothing before **20 agreed journeys**.
  - **Limit:** a replayed question was never really asked, so the replay treats it as unanswered. Only "live"
    has the person's real answers.
- The made-up journeys of `web/scripts/decision-eval.mjs` are scored separately and are never pooled with real
  records.

## Frozen benchmark and the candidate

- **Frozen:** the 0.925 macro-F1 on the 31 held-out made-up journeys is the **historical** benchmark. Nothing is
  tuned against those 31 journeys, and the candidate below is **not scored on them**.
- **Candidate `response-episodes`:** after "I'm okay", a sign that was already going on is not asked about again
  while it lasts, even after 10 minutes.
  - Built from the development half only. It is scored on the development half only (`decision-eval.mjs`,
    `candidatesDevelopmentOnly`).
  - Its real test is the replay on new, independently labelled journeys.
  - The app keeps the response-aware system until that test is done.

## Safety during the study

- **Human confirmation stays mandatory.** No system sends anything without the person's press, unless they
  switched the countdown on themselves. The tests check this for all four systems.
- **112:** VIGILIA never calls 112 by itself.
