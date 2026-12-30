# Objective 2 — choosing a proportionate intervention

30 December 2026. Reproduce: `node web/scripts/decision-eval.mjs --out results/evidence/2026-12-30/decision_eval.json`.

## Two kinds of result

| Kind | Status |
| --- | --- |
| **Controlled scenarios** (made-up journeys, software) | **Measured today**, below |
| **Real-world experiment** (real people, real check-ins) | **Not measured.** No consented user data, and H7 (reply delays) could not run without data |

Everything below is controlled scenarios. It shows how the two systems behave on situations written in advance. It
does **not** show that either one keeps real people safer.

## Set-up

- **Baseline, conventional:** fixed rule thresholds (`web/src/forecast/concern.js`) with a fixed 60-second timer
  (`web/src/session/intervention.js`). This is the system VIGILIA used before.
- **Adaptive:** `concern-v2.js` with `decision.js`. Its waits depend on how strong the signs are. It asks again
  once before escalating, ignores one momentary sound, and offers help choices instead of sending at once.
- **Journeys:** the 14 made-up journeys in `web/test/scripted.js`, run through the real engine. One is the
  person's own request (scored only for "was it sent"), so **13 are scored**.
- **Expected decision** for each (`web/test/scripted-expected.js`): none, check (one question) or offer (help is
  offered). These come from one written rule and were set before scoring, but **I wrote them myself**. They are not
  independent labels. One fix after the first run: the old system's instant request on the answer "someone is
  following me" counts as help given; my first scoring had wrongly counted it as a miss.

## Results (13 journeys, 3.6 simulated hours)

| Measure | Fixed + 60 s | Adaptive | Change |
| --- | --- | --- | --- |
| Decision accuracy | 6/13 = 0.46 | **11/13 = 0.85** | +83% |
| Macro-F1 (none, check, offer) | 0.44 | **0.82** | +88% |
| F1 for "offer help" | 0.29 | **0.89** | |
| Missed interventions (help needed, not offered) | 3 of 4 | **0 of 4** | −100% |
| Unnecessary escalation (help offered when not needed) | 2 of 9 | **1 of 9** | −50% |
| Needless questions | 2 (0.56 per simulated hour) | 2 (0.56 per hour) | 0% |
| Delay from first sign to help | 40 s (1 journey) | 65 s mean (4 journeys) | see below |
| Wait between question and help | always 60 s | 10–120 s by situation | adapts |
| Requests sent without the person's press | 0 | 0 | both comply |
| Person's own request sent | yes | yes | |

False alarms **per user-day** cannot be given: there are no real user-days. The per-hour number is from simulated
journeys.

**Delay, honestly.** The adaptive system offers help 50–70 s after the first sign. In "someone is following me" the
old system was **faster** (40 s against 50 s), because it sent the request at once. The new one first shows the
help choices, waiting for the person's press. In the other three help journeys, the old system never offered help.

**Response-time adaptation.**
- Strong combined signs (running, distress sound, sudden stop): help after 30 s.
- A person who says they are followed: help after 10 s.
- A slow route change alone: help after 120 s, after asking twice.
- The old system waited 60 s in every case.

**Where the adaptive one is still wrong** (2 of 13):
- "Route change alone": help is offered; expected one question only.
- "Microphone lost": no question; expected one, because the route changed for 140 s.

![decisions](results/figures/decision_baseline.svg)
![false alarms](results/figures/false_alarms.svg)
![adaptive](results/figures/decision_confusion_adaptive.svg) ![fixed](results/figures/decision_confusion_fixed.svg)

## Four systems, 30 December 2026 (controlled scenarios only)

| System | File |
| --- | --- |
| 1. Fixed threshold | `fixed-threshold.js`: the rules' ask, offer at once on two kinds of sign |
| 2. Fixed timer | `concern.js` + `intervention.js`: always 60 s (the old system above) |
| 3. Existing adaptive | `concern-v2.js` + `decision.js` (above) |
| 4. Response-aware adaptive | `response-aware.js`: details below |

**What the response-aware system adds:**
1. **It does not offer help on silence and one indirect sign.** Silence plus one route change, stop or run
   leads to two questions, then it stops. A strong distress sound, or signs of different kinds together, still
   lead to an offer.
2. **It asks once about a sign that lasts 3 minutes.** This covers a long run or a long stop, even when the
   rules alone would not ask.
3. **It remembers an answer.** After "I'm okay" or a reason, the same signs are not asked about again for
   10 minutes, unless a new kind of sign appears.

**Data split.** A new grid of 62 made-up journeys: 12 kinds of sign × 5 answers, plus 2 countdown journeys
(`web/test/scenarios.js`).
- Every expected answer comes from one written rule, set before any scoring.
- The grid was split by index into a development half and a held-out half.
- I designed changes 1 and 2 by looking **only at the development half's** mistakes.
- The held-out half was scored **once**, after the design was fixed.
- I wrote both the journeys and the rule, so these are not independent labels.

| Measure | Fixed threshold | Fixed timer | Adaptive | **Response-aware** |
| --- | --- | --- | --- | --- |
| Original 13: accuracy | 0.846 | 0.462 | 0.846 | 0.846 |
| Original 13: macro-F1 | 0.822 | 0.436 | 0.822 | **0.850** |
| Original 13: unnecessary escalation | 1/9 | 2/9 | 1/9 | **0/9** |
| Original 13: needless questions per sim. hour | 0 | 0.56 | 0.56 | 1.67 (worse) |
| Held-out 31: accuracy | 0.645 | 0.613 | 0.710 | **0.935** |
| Held-out 31: macro-F1 | 0.607 | 0.612 | 0.694 | **0.925** |
| Held-out 31: missed assistance | 0.43 | 0.43 | 0.43 | **0.14** |
| Held-out 31: unnecessary escalation | 0.125 | 0.083 | 0.042 | 0.042 |
| Held-out 31: needless questions per sim. hour | 0 | 0.39 | 0.39 | 1.03 (worse) |
| Requests sent without the person's press | 0 | 0 | 0 | 0 |

**The cost.** The response-aware system asks more questions: one about every lasting sign. On the original 13 it
asks about "a film scream heard once" twice, where one question is expected.

**Still wrong on the held-out half (2 of 31):**
- "Run then sudden stop, no answer": it asks twice but does not offer help.
- "Route change and distress sound, answered slowly": it offers help before the slow answer arrives.

**Real-world comparison:** Not measured. The study tools are built: consent, the record with check-in delivery
and response times, blinded annotation and agreement. The protocol is in `docs/research/objective2_study.md`.

The journey page now uses the response-aware system.

## Fewer questions: development-half analysis (30 Dec 2026, evening)

**The held-out 0.925 is frozen as the historical benchmark.** Everything below uses the **development half
only** (31 made-up journeys, 7.75 simulated hours). Evidence: `results/evidence/2026-12-30/decision_eval.json`
(`candidatesDevelopmentOnly`).

**Where the response-aware system's 22 questions go (development half):**
- **18 are needed:** one for each journey that should get a check (13) or an offer (5).
- **2 repeat a question that got no answer,** 2 minutes later. Kept: silence is how a check-in can go wrong,
  and these are the only reminder.
- **1 asks about a long stop** that became a sign only after the person had answered about other signs. Kept:
  it is a new kind of sign.
- **1 asks again about a route change** that the person had answered "okay" to 10 minutes earlier, and that
  never stopped. **This one is removed by the candidate.**

**One wrong escalation, kept on purpose:** in "run, distress sound, stop / okay, slowly" help is offered 30 s
after the question, before the slow "okay". At that moment the journey looks exactly like "…/ no answer", which
should get an offer. Waiting longer would delay real help.

| Development half (31) | Response-aware | Candidate `response-episodes` |
| --- | --- | --- |
| Macro-F1 | 0.956 | 0.956 |
| Missed assistance | 0 / 5 | 0 / 5 |
| Unnecessary escalation | 0.038 | 0.038 |
| Questions | 22 (2.84 per hour) | **21 (2.71 per hour)** |
| Needless questions per hour | 0.52 | **0.39** |
| Mean delay to an offer | 90 s | 90 s |
| Sent without a press | 0 | 0 |

- **What this means:** one question fewer, with no decision changed and no help missed, on journeys I wrote
  myself.
- **Is 95% reached?** Not claimed. The candidate is not scored on the held-out half, which stays frozen. It
  needs new, independently labelled observations (the replay below).

## Study tools built (30 Dec 2026)

| Tool | Where |
| --- | --- |
| Volunteer consent | Settings → Research (since 26 Dec) |
| Rehearsal screen | Settings → Research: a plan written before the journey, used once |
| Blind annotation | `/annotate`: sign onsets (Objective 1) and "what should have happened" (Objective 2) |
| Replay scorer | `web/scripts/replay-score.mjs`: all systems on kept journeys, against agreed blind labels |
| Evaluation dashboard | `results/dashboard.html` (Objective 2 section) |

**Real-world comparison:** still **Not measured**. No volunteer journeys or annotations exist yet.

## Human confirmation and emergency services

- No request is ever sent without the person's press, except by the countdown the person switched on themselves.
  This is checked by `web/test/decision-eval.test.js` and by the browser tests (decision, help).
- VIGILIA never calls 112 or contacts emergency services by itself. "Call 112" is a button the person presses.

## What a real result would need

A consented study: people use VIGILIA on real journeys, and every check-in and answer is logged. Then an
independent person labels what should have happened, without knowing which system decided. That is H7's design,
and it needs ethics approval and participants.
