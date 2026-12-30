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

## Human confirmation and emergency services

- No request is ever sent without the person's press, except by the countdown the person switched on themselves.
  This is checked by `web/test/decision-eval.test.js` and by the browser tests (decision, help).
- VIGILIA never calls 112 or contacts emergency services by itself. "Call 112" is a button the person presses.

## What a real result would need

A consented study: people use VIGILIA on real journeys, and every check-in and answer is logged. Then an
independent person labels what should have happened, without knowing which system decided. That is H7's design,
and it needs ethics approval and participants.
