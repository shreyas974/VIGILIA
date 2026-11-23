# Evaluation protocol amendment v1.1

| Field | Value |
| --- | --- |
| Status | **Proposed.** Takes effect when the team approves it, and before any split below is opened |
| Date | 14 November 2026 |
| Drafted by | Claude (AI assistant), for the VIGILIA team |
| Amends | [Evaluation protocol v1](evaluation_protocol_v1.md), sections 1, 2, 3, 4, 5 and 7 |
| Test data opened before this amendment | **None** ([test opening log](test_opening_log.md) is empty) |
| Label file | Unchanged (`labels_v1.yaml`, digest `0cca6adf…a7b`) |

Every change below was decided from data access, data format or code design, never from a test
result: no test split has been opened.

## 1. Sound expert data (sections 1, 3 and 4), following ADR-0003

**Reason.** AudioSet audio can only be obtained by downloading from YouTube, which the project has
ruled out ([ADR-0003](../decisions/ADR-0003-sound-data-without-youtube-downloads.md)). FSD50K is
downloadable, openly licensed and uses the same AudioSet ontology. All 15 target classes exist in
YAMNet's 521-class map (checked 14 November 2026).

**Coverage.** FSD50K's 200-class vocabulary contains **8 of the 15** target classes (checked 15
November 2026): Screaming, Shout, Yell, Crying/sobbing, Gasp, Gunshot/gunfire, Shatter and
Explosion. Whimper, Wail/moan, Groan, Machine gun, Smash/crash, Breaking and Slap/smack are not
labelled in FSD50K, so a clip containing only those counts as a non-target clip. H2 therefore
covers the 8 classes, and the raw-YAMNet comparator takes its maximum over the same 8. The other 7
classes remain untested until a dataset labelling them is available; this is reported with H2.

| Item | v1 | v1.1 |
| --- | --- | --- |
| Training data | AudioSet strong, training split | FSD50K development set, publisher's "train" clips |
| Calibration (Platt) | 10% of AudioSet training clips | FSD50K development set, publisher's "val" clips |
| H2 test data | AudioSet strong evaluation split | FSD50K evaluation split (10,231 clips), opened once |
| H2 primary endpoint | Event-based AUPRC, any target sound | **Clip-level** AUPRC, any target sound: FSD50K labels give no event times |
| H2 comparator | Raw YAMNet, maximum over covered target classes | The same, maximum over frames and over the 8 target classes FSD50K labels |
| O1.2 (Cllr below 1.0) | AudioSet strong evaluation split | Clip log-likelihood ratios on the FSD50K evaluation split |
| Resampling unit | Clip | Clip (unchanged) |
| Event-based metrics (section 6.2) | Primary | Secondary, on clips the team annotates with event times (ADR-0003) |

FSD50K's evaluation split stays unused for training, as v1 required.

## 2. Fusion test (section 1, H5)

**Reason.** v1 names three drop-out rates but not which one carries the primary endpoint.

- The H5 primary endpoint is computed with **no drop-out** (rate 0). Rates 0.25 and 0.5 are
  secondary and feed the O1.6 check (fused AUPRC falls no more than the joint model's when
  sensors are removed).
- The joint model for each rate is trained with that same group drop-out rate; the group experts
  are trained without drop-out (a removed group contributes a log-likelihood ratio of zero).

## 3. Movement expert (sections 4 and 5, H3)

- **Features.** The movement expert uses the phone accelerometer and gyroscope feature groups,
  the same groups as the movement expert in the fusion test (section 4). The rule baseline uses
  acceleration variability and GPS speed as v1 states, so it sees location features the expert
  does not; the comparison is therefore conservative for the expert.
- **Inner validation people.** For outer fold k, the test people of fold (k + 1) mod 5 of the
  publisher's split; models are trained on the remaining training people (`configs/splits/`).
- **"Stronger of the majority and rule baselines"** is the one with the higher macro-F1 on the
  test predictions (the conservative reading).
- **1-D CNN alternative.** Not run: it needs ExtraSensory's raw sensor measurements, a separate
  download that has not been requested. Reported as a gap.

## 4. Place-and-time model (sections 4 and 6)

- **Resolution choice.** "Hit rate at 5% of area" is computed as PAI at 5%: the hit rate divided
  by the share of cells actually selected, because round(5% x cells) gives 6.1% of cells at
  resolution 7, 5.2% at 8 and 5.0% at 9. Hit rates are reported beside it.
- **Seasonal baseline floor.** Hours with no history get a floor, chosen on the 2024 tuning year
  from 1e-4, 3e-4, 1e-3, 3e-3, 0.01, 0.03, 0.1 and 0.3 to minimise the baseline's own deviance.
- **Model settings** are fixed in code (`vigilia.place.models`), with no tuning beyond early
  stopping on 2024.

## 5. Parts that cannot run yet (sections 1 and 14)

| Part | Blocked by | Effect |
| --- | --- | --- |
| Response model (O2.3) | StudentLife unreachable; K-EmoPhone access not granted | The decision engine runs with an assumed reply-delay curve, marked as an assumption in code and results |
| H7 (decision engine versus fixed rules) | Replays need replies drawn from a fitted response model | Deferred until a reply dataset is available |
| H6 (fall warnings) | KFall access not granted | Cannot run, as section 14 foresaw |

## 6. Still to be fixed in a later amendment (v1.2)

- The replay details of section 8 (context-to-scene table, GeoLife mode pairing, intermittent
  sampling), before any replay opens test people.
- Label mappings for the transfer cities, before their test years are opened.
