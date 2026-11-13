# Evaluation protocol v1

**Frozen on 13 November 2026, before any model is trained and before any test split exists. It
fixes the hypotheses, labels, splits, baselines, metrics, operating points, statistics and pass
rules for every result VIGILIA reports. An analysis that does not follow it is reported as
exploratory.**

| Item | Value |
| --- | --- |
| Version | 1 |
| Frozen on | 2026-11-13 |
| Label definitions | [`src/vigilia/protocol/labels_v1.yaml`](../../src/vigilia/protocol/labels_v1.yaml) |
| Label file SHA-256 | `0cca6adf9f50b0d3cad1e4d30d25b4733b65cd0a8cc6c23d17c8c01408944a7b` (checked by the test suite) |
| Objectives | O1 and O2, verbatim in the [README](../../README.md) |
| Changes | Only by a numbered amendment (section 13) |

**Prior exposure to data.** During planning and M0 (11–13 November 2026) the San Francisco
dispatch API was queried for whole-period totals only: row count, date range, counts by call type,
and counts by call type and disposition. No breakdown by year, hour or place was viewed, and no
model was fitted. For the other datasets only documentation, metadata (row counts, date ranges)
and label vocabularies were read; no records or recordings were downloaded.

**Evidence labels.** Every number in a report carries one of four labels:

| Label | Meaning |
| --- | --- |
| *measured* | Computed by the project's code on real data at a recorded data version |
| *estimated* | Computed from real data under a stated modelling assumption (for example, a composite replay) |
| *expected* | A projection from the literature or the design, not yet measured |
| *target* | A requirement fixed before measurement |

## 1. Hypotheses and pass rules

### Confirmatory hypotheses

These eight tests form one family. Each has one primary endpoint; everything else is secondary.

| ID | Claim | Objective | Primary endpoint | Comparator | Pass rule |
| --- | --- | --- | --- | --- | --- |
| H1 | Place-and-time forecasts beat seasonal history | O1.5, SC3 | Mean Poisson deviance per hexagon-hour, 1-hour horizon, 2025 test year | Seasonal-history baseline | Lower deviance, significant after Holm |
| H2 | The sound expert beats raw YAMNet | O1.2, SC2 | Event-based AUPRC for any target sound, AudioSet strong evaluation split | YAMNet scores for the same classes | Higher AUPRC, significant after Holm |
| H3 | The movement expert beats simple baselines on unseen people | O1.3, SC2 | Macro-F1 over the 8 ExtraSensory state labels | Stronger of the majority and rule baselines | Higher macro-F1, significant after Holm |
| H4a | The route expert forecasts departures 5 minutes ahead | O1.4, SC4 | AUPRC for a departure starting within 5 minutes, unseen people | Stronger of the base-rate and current-distance baselines | Higher AUPRC, significant after Holm |
| H4b | The same, 10 minutes ahead | O1.4, SC4 | As H4a, within 10 minutes | As H4a | As H4a |
| H5 | Separately trained experts combine almost as well as one joint model | O1.6, gate G3 | Mean AUPRC over the 10 ExtraSensory state and context labels in the label file: likelihood-ratio fusion minus joint model (section 4) | Joint model | Difference above −0.05 (non-inferiority), significant after Holm |
| H6 | Warnings come before the event | O1.7 | Median KFall lead time at the operating point (section 7) | Zero | Median above zero, significant after Holm. Falls with no warning count as below zero, so this needs more than half of falls warned before impact |
| H7 | The decision engine beats fixed rules | O2.4, SC5 | False contact alerts per session-hour on everyday-life replay, at a matched missed-event rate | Best fixed-rule baseline (section 5) | Ratio below 1, significant after Holm |

### Target checks

A target is met when its point estimate meets the target. The 95% interval is always reported. When
the interval crosses the target, the result is reported as "met on the point estimate, not
confirmed".

| Criterion | Target | Data |
| --- | --- | --- |
| SC3 live | H1's deviance improvement has the same sign over at least 28 days of live forecasts, and its 95% interval excludes zero | T2 live forward test |
| SC5 | False-alert ratio of H7 at most 0.70; median delay to first intervention no more than 15 s longer than the baseline's; missed-event rate no more than 5 percentage points higher (upper 95% bound) | T3 and T4 replays |
| SC6 | At most 2 discreet checks (L1) per user-day and at most 1 contact alert (L2 or above) per user-month, with a user-day taken as 3 hours of session time (section 6.6) | T3 replay; measured again in T5 |
| O1.2 | Sound expert Cllr below 1.0 | AudioSet strong evaluation split |
| O1.5 | Place model calibration slope between 0.9 and 1.1, and total predicted within 10% of total observed | 2025 test year |
| O1.6 | Fused forecast expected calibration error at most 0.05; with sensors removed, fused AUPRC falls no more than the joint model's | ExtraSensory |
| O2.3 | Predicted probability of a reply within 5 and within 15 minutes within 0.05 of the observed rate, on unseen people | StudentLife; K-EmoPhone if granted |
| SC7, SC8 and engineering | Section 11 | Tests and phones |

## 2. Labels

The label file is the authority. This section adds only how labels are applied.

- **Place and time.** Records are de-duplicated by dispatch (CAD) number. Local time is
  America/Los_Angeles. Calls that the dataset publishes without a location cannot be placed in a
  hexagon and are excluded. Sensitive call types are likely among them, so their count by call type
  is reported in M1 as a known gap. The two sensitivity variants and the strict priority-A variant
  are reported beside every primary place result.
- **Sound.** The primary target is any of the 15 target classes (class-agnostic). Results per
  target group are secondary. A detection in TAU everyday audio counts as a false alarm for burden
  purposes even if a shout is really present, because no incident is present. A random sample of 100
  such detections is listened to, and the share containing a target sound is reported.
- **Movement.** ExtraSensory labels that a participant left blank are missing, not negative. They
  are excluded per label.
- **Route.** The departure distance d is the smallest candidate (100, 200 or 400 m) for which fewer
  than 5% of validation users' trips that follow a routine corridor end to end (at least 90% of
  map-matched segments on the corridor) register a departure. This choice depends on GPS noise, not
  on model performance. Forecasts are issued every 30 s while the user is on a trip and inside the
  corridor. The label is whether a departure starts within the horizon.
- **Response.** Reply delays are right-censored as the label file states. Whether StudentLife
  records the time a prompt was delivered is checked in M1 (section 14).

## 3. Data splits

Splits are generated in M1 with seed 20261113, written to `configs/splits/`, and committed with
their SHA-256 digests before any model is trained. Test data is opened as section 13 describes.

| Dataset | Split | Resampling unit for intervals |
| --- | --- | --- |
| SF dispatch (closed) | Train 2015–2023; tune 2024; test 2025, opened once | Calendar week (Monday to Sunday, local time) |
| SF real-time feed | Live forward test from the date the place model is frozen | Day |
| Chicago, Seattle, New Orleans | Same method, each city's own years; labels mapped in amendment v1.1 before any test year is opened | Calendar week |
| AudioSet strong | Official train and evaluation splits; 10% of training clips, grouped by video, held out for validation and calibration | Clip |
| FSD50K | Evaluation split only, for cross-dataset testing; never used for training | Clip |
| TAU Urban 2020 Mobile | Real devices A, B and C only; the official development fold's training list for validation, its evaluation list for testing | Recording location (city and location ID) |
| ExtraSensory | 5-fold split by person, using the published fold files if available, otherwise seeded | Person |
| WISDM 2019, UCI HAR | Split by person; cross-dataset tests only | Person |
| KFall | 4 folds by person | Person |
| GeoLife | 60% / 20% / 20% of people for train, validation, test. Within each test person, corridors come from their earlier half of trips by time and forecasts are scored on the later half | Person |
| StudentLife, K-EmoPhone | 5 folds by person | Person |
| Field pilot (T5) | No model is trained on pilot data | Participant |

## 4. Models

| Part | Model | Notes |
| --- | --- | --- |
| Place and time (M07) | LightGBM with a Poisson objective on H3 hexagons; features: hour of week, recent nearby calls, weather, darkness, map context | H3 resolution chosen from 7, 8 and 9 on the 2024 tuning year by hit rate at 5% of area (comparable across resolutions). In the belief, the place prior may move the odds at most 3 times up or down from the city-wide value for that hour, a design limit so that place alone never outweighs personal evidence |
| Sound (M04) | YAMNet embeddings, small classifier head, temporal smoothing, Platt calibration on the validation clips | Output: log-likelihood ratio per frame (0.96 s windows, 0.48 s hop) |
| Movement (M05) | Gradient boosting (LightGBM) on window features; a 1-D CNN as the alternative | Per-label calibration on inner validation folds |
| Falls (M05, KFall) | A KFall-specific detector of the same form | KFall uses an inertial sensor on the lower back, not a phone, so its results do not transfer to phone placement without testing |
| Route (M06) | Hidden-Markov map matching, stay points, per-person corridor, departure forecast | Corridor built only from each person's earlier trips |
| Response (M10) | Survival model of reply delay with context covariates; per-person Bayesian updating | See the silence assumption below |
| Fusion and forecaster (M08, M09) | Calibrated log-likelihood ratios summed with leaky accumulation and CUSUM persistence ([Page, 1954](https://doi.org/10.2307/2333009)) | If learned stacking weights improve fused Cllr by more than 0.05 on validation, the engine uses the learned weights. This rule is fixed now |
| Decision engine (M11, M12) | Expected-cost choice over L0–L3 with value-of-information asking; L4 only after human confirmation | Cost table fixed on validation data (section 7) |

**Silence assumption (A1).** No data records how people reply while a real incident develops. The
probability of no reply by time t during a developing concern is therefore set to its upper bound,
1. The evidence from silence is then the largest it can be: log(1 / S0(t)), where S0(t) is the
probability of no reply by t in ordinary life, estimated from real prompt data. Only S0 is tested.
A1 is reported as an assumption with every decision result.

**Fusion test (H5).** ExtraSensory sensor groups map to VIGILIA's experts: phone accelerometer and
gyroscope (movement), location features (route and place), audio features (sound; the dataset
holds summary features, not raw audio). Watch and phone-state features are excluded because VIGILIA
does not use them. Each group gets its own LightGBM, calibrated to a likelihood ratio on the inner
validation fold, and the ratios are summed. The joint model is one LightGBM on the same groups. At
test time each group is removed independently with probability 0, 0.25 or 0.5.

## 5. Baselines and ablations

| Part | Simple baseline | Established method |
| --- | --- | --- |
| Place and time | Seasonal history: mean count for the same hexagon and hour of week over the previous 52 weeks, using only data available at forecast time | Self-exciting point process ([Mohler et al., 2011](https://doi.org/10.1198/jasa.2011.ap09546)) |
| Sound | Loudness (RMS energy) threshold | Raw YAMNet scores, maximum over the target classes it covers |
| Movement | Majority value per label; a rule set on acceleration variance and speed, tuned on training folds | 1-D CNN |
| Route | Base rate (constant score); current distance from the corridor divided by d | First-order Markov model of road-segment transitions from the person's training trips |
| Response | Kaplan–Meier curve of the training people | Cox proportional-hazards model |
| Fusion | Joint model: one LightGBM on the concatenated sensor groups, trained with the same random sensor drop-out | — |

**Decision baselines.** All read the same forecast p_t as the engine, so a difference comes from
the decision rule alone.

| ID | Rule |
| --- | --- |
| B-SOS | No automatic action; manual SOS only. Reference point: no false alerts, every event missed |
| B-THR | When p_t reaches τ, alert contacts (L2) at once |
| B-TIMER | When p_t reaches τ, send a discreet check (L1); with no reply within T minutes (T from 2, 5 or 10, chosen on validation), alert contacts (L2) |

The "best fixed-rule baseline" in H7 is whichever of B-THR and B-TIMER has fewer false contact
alerts on validation data at the matched missed-event rate.

**Ablations** (reported, not tested for significance): each sensor group removed; persistence
(CUSUM) removed; the asking rule removed; the place prior removed; silence evidence removed.

## 6. Metrics

1. **AUPRC** is average precision: the step-wise area under the precision–recall curve. It is
   preferred to ROC-AUC because targets are rare
   ([Saito and Rehmsmeier, 2015](https://doi.org/10.1371/journal.pone.0118432)). ROC-AUC is
   reported as secondary.
2. **Event-based sound metrics** follow
   [Mesaros, Heittola and Virtanen (2016)](https://doi.org/10.3390/app6060162) with the collars in
   the label file (onset 0.5 s, offset 1.0 s). Detected events are runs of frames whose smoothed
   score is at or above the threshold, with one-frame gaps merged. Each reference event is matched
   at most once. Event-based AUPRC sweeps the threshold over 200 quantiles of the frame scores and
   takes the step-wise area. Event-based F1 is reported at the operating point.
3. **Poisson deviance** is the mean over hexagon-windows of 2[y log(y/μ) − (y − μ)], with
   y log y = 0 at y = 0.
4. **Hit rate and PAI.** In each forecast window, hexagons are ranked by forecast count. The top
   hexagons covering 5% of the city's hexagons are selected. Hit rate is the share of all target
   calls that fall in selected hexagons, pooled over the test year. PAI is hit rate divided by area
   share ([Chainey, Tompson and Uhlig, 2008](https://doi.org/10.1057/palgrave.sj.8350066)). 1% and
   10% are reported as secondary.
5. **Calibration.**
    - Brier score: mean of (p − y)², a strictly proper score
      ([Gneiting and Raftery, 2007](https://doi.org/10.1198/016214506000001437)).
    - Expected calibration error over 10 equal-count bins
      ([Naeini, Cooper and Hauskrecht, 2015](https://doi.org/10.1609/aaai.v29i1.9602)), with a
      reliability diagram.
    - Cllr for likelihood ratios
      ([Brümmer and du Preez, 2006](https://doi.org/10.1016/j.csl.2005.08.001)), with its minimum
      after optimal monotone recalibration, which separates discrimination from calibration loss.
    - For counts: the slope b of the Poisson regression log E[y] = a + b log μ, and the ratio of
      total observed to total predicted.
6. **Burden rates.** Discreet checks (L1) and contact alerts (L2 or above) are counted separately,
   per session-hour. A user-day is taken as 3 hours of session time, a declared usage assumption
   (a commute and an evening journey). SC6 therefore means at most 0.67 checks and at most 0.011
   contact alerts per session-hour. The same rates are also shown for 1, 8 and 24 hours a day. The
   field pilot measures real session time per day.
7. **Delay and missed events.** Delay runs from a labelled event onset to the first decision at L1
   or above. An event with no such decision within W = 60 s is missed and counts in the
   missed-event rate, not in delay statistics. Median and 90th percentile delays are reported;
   W = 30 s and 120 s are sensitivity analyses.
8. **Lead time** is defined in the label file. Lead-time distributions are reported for warned
   falls, alongside the warned share.
9. **Survival metrics.** Uno's concordance at 60 minutes
   ([Uno et al., 2011](https://doi.org/10.1002/sim.4154)), integrated Brier score over 0–60
   minutes with censoring weights
   ([Graf et al., 1999](https://doi.org/10.1002/(sici)1097-0258(19990915/30)18:17/18%3C2529::aid-sim274%3E3.0.co;2-5)),
   and calibration of the probability of a reply within 5 and within 15 minutes against
   Kaplan–Meier estimates, by decile of prediction.
10. **Neighbourhood audit.** For each San Francisco neighbourhood: observed over predicted
    target calls in the test year, with 95% intervals. A neighbourhood whose interval excludes 1
    and whose ratio lies outside 0.8–1.25 is flagged, investigated and documented. Flags never lead
    to results being withheld.

## 7. Operating points

Every threshold is fixed on training or validation data, then frozen before test data is opened.

| Part | How the operating point is set |
| --- | --- |
| Sound expert (reporting) | Threshold giving 1.0 false alarm per hour on TAU validation audio |
| Movement expert | Per-label threshold that maximises F1 on the inner validation fold |
| KFall detector | Threshold at which at most 5% of activity-of-daily-living trials in the training folds raise an alarm; 1% and 10% as sensitivity analyses |
| Decision engine | Cost table and persistence threshold chosen on validation people so that the SC6 budget is met there |
| B-THR, B-TIMER | τ set so that the baseline's missed-event rate on validation events equals the engine's validation missed-event rate; T for B-TIMER chosen from 2, 5 or 10 minutes to minimise validation false contact alerts |

## 8. Everyday-life and timed-event replays (tiers T3 and T4)

No public dataset records sound, movement, route and place for the same people at the same time.
The whole-chain replays therefore assemble real streams recorded separately. Their results are
labelled *estimated*. The only whole-chain *measured* burden comes from the field pilot (T5).

- **Sessions.** In ExtraSensory, a replay session is a period labelled `OR_outside`, `IN_A_CAR` or
  `ON_A_BUS`, joined across gaps of up to 5 minutes, matching VIGILIA's user-started journey
  sessions. As a stress test, each recorded day is also replayed as a single session.
- **Movement** comes from the ExtraSensory test people (phone sensors).
- **Sound** comes from TAU real-device recordings whose scene matches the session context (outdoor
  scenes when outside; bus, tram or metro scenes in a vehicle). Contexts with no matching TAU scene
  are replayed with the sound channel unavailable, and this share of time is reported.
- **Route** comes from GeoLife test people's later trips, paired by transport mode where GeoLife
  labels it.
- **Place.** The place prior is the 2025 test-year forecast at the session's local hour and day of
  week, for a hexagon drawn uniformly from those with at least one dispatch record in 2024.
- **Pairing.** Streams are paired at random within matched context, with 20 random pairings per
  person. The correlation between experts measured on ExtraSensory's real joint data (H5) is
  reported beside the replay results, because the pairing assumes independence.
- **Replies.** When the engine sends a discreet check during everyday replay, the reply and its
  delay are drawn from the response model of held-out people, and the reply is "I'm OK".
- **Timed events (T4).** A KFall fall trial (through the KFall detector) or an AudioSet clip
  containing a target event is inserted at a random time into an everyday session. Audio is spliced
  as waveforms with a 50 ms cross-fade and processed by the full sound pipeline. Two reply
  scenarios are reported: R1, the user answers "I need help" after a delay drawn from the response
  model; R2, the user cannot answer.
- **Fixed in amendment v1.1, before M9 opens any replay on test people:** the exact context-to-scene
  table, the GeoLife mode pairing, and how intermittent sampling (ExtraSensory records 20 s of each
  minute) is advanced without inventing sensor values.

## 9. Live forward test (tier T2)

- Starts when the place model is frozen after the 2025 test-year evaluation, and lasts at least 28
  days. If the recorder misses more than 5% of hours, it is extended until 28 days with at least 95%
  coverage are collected.
- Each hour, the server issues forecasts for every hexagon for the next 1 and 3 hours, using only
  data published at least 10 minutes earlier.
- Each forecast file is hashed. A daily SHA-256 chain of these hashes is committed and pushed to
  the project's remote repository, whose server records when each push arrives. This gives a
  timestamp the team cannot change.
- Outcomes are taken from the closed-calls dataset (final call type) no earlier than 7 days after
  each window ends, so the live test uses the same label as the test year. The real-time archive
  supplies features only.

## 10. Statistics

- **Intervals.** 95% percentile bootstrap with 2,000 resamples and seed 20261113, resampling the
  units in section 3 ([Efron and Tibshirani, 1993](https://doi.org/10.1007/978-1-4899-4541-9)).
  Comparisons resample the same units for both systems (paired). Weeks and days are resampled as
  whole blocks, as for dependent series
  ([Künsch, 1989](https://doi.org/10.1214/aos/1176347265)).
- **One-sided p-values** are (1 + number of resamples with no improvement) / 2,001. For H5, "no
  improvement" means a difference at or below −0.05.
- **Multiplicity.** Holm's step-down procedure across H1–H7 (8 tests) at family-wise α = 0.05: sort
  the p-values; reject the i-th smallest while it is at most 0.05 / (9 − i); stop at the first that
  is not.
- **Rates.** Pooled rates get exact Poisson intervals
  ([Garwood, 1936](https://doi.org/10.2307/2333958)); person-bootstrap intervals are also reported
  and are primary, because people differ. With zero events, the upper bound is reported.
- **Sample size.** No power calculation is possible before the data are validated in M1. Each
  result states its number of units (people, weeks, events). A result whose interval includes both
  a meaningful gain and a loss is reported as inconclusive, never as "no difference".

## 11. Safety properties and engineering targets

**Safety properties (SC7).** Each is a property-based test. CI runs 100,000 generated cases per
property on every push to the main branch; local runs use 2,000. SC7 requires 100%.

| ID | Property |
| --- | --- |
| P1 | L4 is never chosen unless the input contains a human confirmation |
| P2 | Manual SOS alerts the user's contacts within one update, whatever the forecasts, sensors or earlier state |
| P3 | Silence alone never reaches L2: if no expert has contributed positive evidence in the session, no pattern of missing replies raises the level above L1 |
| P4 | Raising one expert's evidence, with everything else fixed, never lowers the risk p_t |
| P5 | A higher p_t, with everything else fixed, never selects a lower level among L0–L3 |
| P6 | A missing sensor adds zero evidence and never narrows the uncertainty interval |
| P7 | Monitoring loss is always reported: if any expert is unavailable for more than 30 s, or a session stops without the user ending it, the user is notified and the event is logged |
| P8 | Every decision is logged with all its inputs and a reason code |
| P9 | Alerts go only to contacts the user registered and who accepted |

Mutation testing (mutmut) must catch every mutation of the safety guard at each milestone.

**Engineering targets** (*targets*; the battery figure is set by this protocol, as the plan
required):

| Measure | Target |
| --- | --- |
| Update interval | Every 5 s |
| Compute per update | 95th percentile at most 100 ms on the reference mid-range phone |
| Battery | At most 8 percentage points of a full charge per session hour above the phone's idle drain, so a 3-hour session uses at most a quarter of a charge |
| Monitoring active (SC8) | At least 95% of session time |
| End to end (SC8) | All flows pass on at least 2 phone models |
| Python–Kotlin conformance | Every log-likelihood ratio and probability within 1e-6; identical levels |
| API | 95% of requests within 300 ms at 50 requests a second |
| Unit coverage | At least 90% of lines and branches in the core engine |

## 12. Reporting rules

- Every pre-registered analysis is reported, including those that fail. Anything else is labelled
  exploratory.
- Every number carries its evidence label, its data version (checksum), the code commit, the
  configuration, the seed and its MLflow run ID, so it regenerates from a clean copy (SC9).
- For every model, the 20 worst false alarms and the 20 worst misses are reviewed and grouped by
  cause.
- Each model has a model card listing its training datasets and their licences.
- Sensitivity to real personal-safety incidents is reported as **not measured**: no dataset of
  real incidents exists for it.
- Transfer to Indian cities is reported as **untested** until an incident-level Indian source is
  available.

## 13. Change control

- **Amendments** are numbered v1.1, v1.2 and so on. Each records its date, author, reason, the
  sections changed, and which test data (if any) had already been opened. A change to the label
  file needs a new label file and digest. Earlier versions stay in the repository history.
- If an endpoint changes after its test data was opened, the result under the original endpoint is
  still reported.
- **Known amendment v1.1:** transfer-city label mappings (before M3 opens those test years) and the
  replay details in section 8 (before M9).
- **Test opening log.** Each opening of a test split is recorded in
  [test_opening_log.md](test_opening_log.md) before it happens: dataset, split, date, commit, and
  person. The 2025 San Francisco test year is opened once.

## 14. Open items that affect evaluation

| Item | Effect if unresolved | Resolved in |
| --- | --- | --- |
| Whether StudentLife records prompt delivery times | Without them, StudentLife gives only delays of answered prompts, and K-EmoPhone becomes necessary for O2.3 | M1 |
| KFall and K-EmoPhone access | Without KFall, H6 cannot run; without K-EmoPhone, O2.3 rests on StudentLife alone | Access requests sent in M0 |
| Which of the 15 target classes YAMNet covers | Classes it lacks are reported and excluded from the YAMNet baseline | M1 |
| ExtraSensory published fold files | A seeded split is used instead | M1 |
| Number of GeoLife people with at least one routine corridor | Sets the size of H4 | M1 |
| Whether the SF closed dataset carries a neighbourhood field | Otherwise hexagon centres are joined to the city's neighbourhood boundaries | M1 |
| Reference mid-range phone and second test phone | Named, with Android versions, before M11 | M11 |
| Home and other indoor scenes are missing from TAU | Sound burden at home is not covered by T3 | Reported as a limitation |

## References

- Brümmer, du Preez. Application-independent evaluation of speaker detection. *Computer Speech and
  Language* 20(2–3), 2006. [doi:10.1016/j.csl.2005.08.001](https://doi.org/10.1016/j.csl.2005.08.001)
- Chainey, Tompson, Uhlig. The utility of hotspot mapping for predicting spatial patterns of crime.
  *Security Journal* 21(1–2):4–28, 2008. [doi:10.1057/palgrave.sj.8350066](https://doi.org/10.1057/palgrave.sj.8350066)
- Efron, Tibshirani. *An Introduction to the Bootstrap*. Springer, 1993.
  [doi:10.1007/978-1-4899-4541-9](https://doi.org/10.1007/978-1-4899-4541-9)
- Garwood. Fiducial limits for the Poisson distribution. *Biometrika* 28(3/4):437–442, 1936.
  [doi:10.2307/2333958](https://doi.org/10.2307/2333958)
- Gneiting, Raftery. Strictly proper scoring rules, prediction, and estimation. *Journal of the
  American Statistical Association* 102(477):359–378, 2007. [doi:10.1198/016214506000001437](https://doi.org/10.1198/016214506000001437)
- Graf, Schmoor, Sauerbrei, Schumacher. Assessment and comparison of prognostic classification
  schemes for survival data. *Statistics in Medicine* 18(17–18):2529–2545, 1999.
  [doi:10.1002/(sici)1097-0258(19990915/30)18:17/18<2529::aid-sim274>3.0.co;2-5](https://doi.org/10.1002/(sici)1097-0258(19990915/30)18:17/18%3C2529::aid-sim274%3E3.0.co;2-5)
- Künsch. The jackknife and the bootstrap for general stationary observations. *Annals of
  Statistics* 17(3):1217–1241, 1989. [doi:10.1214/aos/1176347265](https://doi.org/10.1214/aos/1176347265)
- Mesaros, Heittola, Virtanen. Metrics for polyphonic sound event detection. *Applied Sciences*
  6(6):162, 2016. [doi:10.3390/app6060162](https://doi.org/10.3390/app6060162)
- Mohler, Short, Brantingham, Schoenberg, Tita. Self-exciting point process modeling of crime.
  *JASA* 106(493), 2011. [doi:10.1198/jasa.2011.ap09546](https://doi.org/10.1198/jasa.2011.ap09546)
- Naeini, Cooper, Hauskrecht. Obtaining well calibrated probabilities using Bayesian binning.
  *AAAI* 29(1), 2015. [doi:10.1609/aaai.v29i1.9602](https://doi.org/10.1609/aaai.v29i1.9602)
- Page. Continuous inspection schemes. *Biometrika* 41(1/2), 1954.
  [doi:10.2307/2333009](https://doi.org/10.2307/2333009)
- Saito, Rehmsmeier. The precision-recall plot is more informative than the ROC plot when
  evaluating binary classifiers on imbalanced datasets. *PLOS ONE* 10(3):e0118432, 2015.
  [doi:10.1371/journal.pone.0118432](https://doi.org/10.1371/journal.pone.0118432)
- Uno, Cai, Pencina, D'Agostino, Wei. On the C-statistics for evaluating overall adequacy of risk
  prediction procedures with censored survival data. *Statistics in Medicine* 30(10):1105–1117,
  2011. [doi:10.1002/sim.4154](https://doi.org/10.1002/sim.4154)

Every reference above was checked against Crossref on 13 November 2026.
