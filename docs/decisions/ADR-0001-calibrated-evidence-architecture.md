# ADR-0001: Calibrated evidence from separate experts, with a separate guarded decision engine

| Field | Value |
| --- | --- |
| Status | Accepted (with the plan's approval, 13 November 2026) |
| Deciders | Project team |
| Related | [Evaluation protocol v1](../protocol/evaluation_protocol_v1.md), sections 4 and 11; [prior-art search](../research/prior_art_search.md) |

## Context

- Objective 1 needs sound, movement, location, route and environmental context together. No public
  dataset records these for the same people at the same time, let alone during real incidents
  (plan, B4). One model trained end to end on all inputs is therefore impossible.
- Each input has its own real labelled data: SF dispatch records for place and time, AudioSet and
  FSD50K for sound, ExtraSensory, WISDM and KFall for movement, GeoLife for routes.
- Sensors drop out on phones (permissions, battery saving, a pocketed phone), so missing inputs are
  normal, not exceptional.
- Objective 2 needs risk, uncertainty and persistence as explicit inputs, and the safety rules must
  hold whatever the models output.

## Decision

1. **Each expert outputs a calibrated log-likelihood ratio** for "a concern is developing", plus an
   availability and quality flag. Calibration is fitted on held-out real data from that expert's
   own datasets.
2. **A missing expert adds zero evidence** and widens the uncertainty interval.
3. **Evidence accumulates and fades** per expert, with persistence tracked by a CUSUM statistic
   ([Page, 1954](https://doi.org/10.2307/2333009)).
4. **The belief** is the place-and-time prior in log-odds plus the accumulated evidence:
   ℓ_t = logit(π_t) + Σ_k S_k,t. The place prior may move the odds at most 3 times up or down from
   the city-wide value for that hour.
5. **If the independence assumption fails** (fused Cllr worse than learned stacking weights by more
   than 0.05 on validation), the engine uses learned weights on the same ratios. This rule is fixed
   in the protocol.
6. **The decision engine is separate.** It chooses L0–L3 by expected cost, with value-of-information
   asking. A hard safety guard sits outside the optimisation: L4 only after human confirmation; SOS
   always works; silence alone never reaches L2; monitoring loss is always reported.
7. **No reinforcement learning.** No environment, reward data or safe exploration exists for real
   incidents.

## Alternatives considered

| Alternative | Why not chosen |
| --- | --- |
| One deep multimodal model trained end to end | Needs joint data that does not exist |
| Fixed thresholds per sensor | Uncalibrated; scores from different sensors cannot be compared or combined |
| Bayesian network over all variables | Needs joint conditional distributions that no dataset provides |
| Learned decision policy (reinforcement learning) | No reward data; exploring on real people is unsafe |
| Averaging probabilities across experts | Discards how strong each piece of evidence is, and handles missing experts poorly |

## Consequences

- Each expert can be trained, calibrated and tested on its own real data (tier T1), and replaced
  without retraining the others.
- The sum assumes experts are conditionally independent. Hypothesis H5 tests this on ExtraSensory's
  real joint data, and the replay results report the measured correlation.
- Every decision can be explained as "which expert contributed how much evidence", which supports
  the decision log (safety property P8).
- The arithmetic is simple enough to port to Kotlin and check against the Python reference to
  within 1e-6.
- Likelihood-ratio fusion is not new ([Brümmer and du Preez, 2006](https://doi.org/10.1016/j.csl.2005.08.001)).
  What VIGILIA may claim is its use for personal safety from separately collected datasets, with
  the independence assumption tested (prior-art search, section 4).
