# Objective 1 — forecasting emerging risk

Status on 30 December 2026. **Every number below is historical**: from the confirmatory tests opened on
23 Nov 2026 at commit `a29091f` (`docs/results/*.json`, `docs/models/*.md`). The raw data was deleted afterwards,
so none of them can be rerun on this laptop today (see [DATASET_INVENTORY.md](DATASET_INVENTORY.md)). Nothing
here was reproduced in this session. "Not measured" means the test did not compute that number; it is not zero.

## The tests

| | H1 place and time | H2 sound | H3 movement | H4a/H4b route | H5 fusion |
| --- | --- | --- | --- | --- | --- |
| Claim | forecasts beat seasonal history | expert beats raw YAMNet | expert beats rule | expert beats distance rule | fusion not worse than joint model (margin −0.05) |
| Dataset | SF dispatched calls (DataSF), 2025 test year | FSD50K | ExtraSensory | GeoLife 1.3 | ExtraSensory |
| Split | time: train earlier years, test 2025 | FSD50K's own eval set | **person-held-out**, 5 folds | **person-held-out** | person-held-out |
| Training | ~6.0 M cell-hours sampled (1 h) | 36,796 clips (1,825 target) | 60 people in folds | 18,072 rows, 43 people | as H3 |
| Validation | 1.5–8.8 M cell-hours | 4,170 clips | in folds | 2,858 rows, 10 people | in folds |
| Test | 8,733,720 cell-hours, 57,148 calls | 10,231 clips, 713 target | 377,346 examples, 60 people | 13,376 rows, 11 people (1,142 / 1,716 positive) | 377,346 examples |
| Model | LightGBM Poisson on H3 cells (res. 9) | small network on YAMNet frames, linear-softmax pooling, Platt | LightGBM per sensor group, calibrated | LightGBM + Platt | likelihood-ratio fusion of experts |
| Measure | deviance (lower better) | AUPRC | macro-F1 | AUPRC | mean AUPRC |
| Model | 0.0514 | **0.623** | 0.424 | 0.192 / 0.231 | 0.534 |
| Stronger baseline | seasonal 0.0580 | YAMNet 0.423 | rule 0.432 | distance 0.189 / 0.225 | joint 0.514 |
| Difference (95% CI) | 0.0066 (0.0065–0.0067) | +0.200 (0.167–0.233) | −0.009 (−0.026–0.011) | +0.003 (−0.021–0.010) / +0.006 (−0.018–0.023) | +0.020 (0.006–0.032) |
| Relative to baseline | 11.4% lower deviance | +47% AUPRC | −2% | +2% / +3% | +4% |
| Passed (Holm) | **yes** | **yes** | no | no / no | **yes** |
| Other | top 10% of cells hold 58.0% of calls (seasonal 48.2%); calibration slope 1.00 | ROC AUC 0.893 vs 0.855; ECE 0.010; Cllr 0.686 | majority baseline 0 | ROC AUC 0.697 vs 0.672; ECE 0.026 | — |
| Accuracy, precision, recall, F1, false-positive and false-negative rate | Not measured | Not measured | macro-F1 only | Not measured | Not measured |
| Reproducible today | no: data deleted | no | no | no | no |

Two more were planned and **not run**: H6 (warnings come before falls; KFall access not granted) and H7 (engine
beats fixed rules on false contact alerts; no reply-delay data). So **forecasting lead time was never measured.**

Sound in city noise (TAU, 988 recordings, 2.7 h, three phones): **1.09 false alarms per hour** (95% CI 0–3.0),
mostly in airports (7.3/h) and metro stations (3.6/h), none in buses, streets or parks. Historical.

## What these mean

- Two parts clearly beat their baselines: place-and-time forecasting (H1) and the sound expert (H2).
- Movement (H3) and route (H4) were **no better than simple rules**. The app keeps the rules where a model did not help.
- Fusing the experts (H5) is not worse than one joint model. It is better by 0.02 AUPRC, so fusion is a sound design.
- H1 was measured in **San Francisco**, not Bengaluru. **There is no Bengaluru geographical risk model**:
  no street-level incident data for Bengaluru is public, and VIGILIA never spreads city totals over streets.

## New comparisons, 30 December 2026 (cross-validated by person; not confirmatory)

### Reproduction of the ExtraSensory movement experts (H3 and H5 data)

**What was rerun**
- ExtraSensory (60 people) was re-downloaded and checked against its lock.
- All 50 expert models were rebuilt on the validation people only. The frozen test folds were **not** reopened.

**Result: exact reproduction.**
- All 70 validation AUPRC values equal the committed card (largest difference 0).
- The stacking gain is also the same.
- Evidence: `results/evidence/2026-12-30/extrasensory_develop_compare.json` and the rebuilt card beside it.

### Movement: still, walking or running from 5 s of the phone accelerometer

**Set-up**
- **Data:** WISDM 2019, 51 people. The download was checked against its lock (SHA-256).
- **Split:** the committed 5 folds by person, so every person is a test person exactly once.
- **Early stopping:** the networks stop on 8 training people of each fold, never on the fold's test people.
- **Reuse:** WISDM people were used before, so this is a comparison, not a new confirmatory test.
- **Evidence:** `results/evidence/2026-12-30/har_compare.json`, made by `src/vigilia/forecast/har_compare.py`.

| Model | Parameters | Macro-F1 | Accuracy | Calibration error | Other activities called "running" | CPU ms per window |
| --- | --- | --- | --- | --- | --- | --- |
| **Logistic on 17 features (in the app)** | 54 | **0.987** | **0.989** | 0.004 | 1.1% | <0.1 |
| 1D CNN | 23,427 | 0.983 | 0.985 | 0.002 | 0.5% | 0.7 |
| CNN-LSTM | 44,163 | 0.984 | 0.986 | 0.002 | 0.6% | 1.3 |
| TCN | 63,075 | 0.983 | 0.984 | 0.002 | **0.5%** | 4.4 |

**Result**
- The existing small model is the best on macro-F1, and it stays.
- The networks are slightly better calibrated.
- The networks halve false "running" on the 13 other WISDM activities (kicking, eating and so on).
- Every model is above 95% macro-F1 on this narrow three-class task. This task is not H3: H3 is 8 labels on
  ExtraSensory, in-the-wild minutes, with macro-F1 0.42.
- No network was put in the app.

### Route: will the person leave their usual corridor within 5 or 10 minutes?

**Set-up**
- **Data:** GeoLife: 33 training people (5-fold cross-validation grouped by person) and
  9 validation people. The test people were never read.
- **The Beijing road map** used for map matching was re-downloaded. BBBike rebuilds it every week, so it is newer than
  in November.
- **Reproduction:** the distance rule still gives exactly the historical validation AUPRC (0.238 and 0.262, as in
  `docs/models/route_v2.md`).
- **Evidence:** `results/evidence/2026-12-30/route_compare.json`, made by `src/vigilia/route/compare.py`.

| Model | CV 5 min | CV 10 min | **Validation 5 min** | **Validation 10 min** |
| --- | --- | --- | --- | --- |
| **Distance rule (in the app)** | 0.213 | 0.290 | 0.238 | 0.262 |
| Isolation Forest (unsupervised) | 0.234 | 0.312 | 0.161 | 0.188 |
| Sequence: last minute of distance, speed, heading | 0.221 | 0.300 | 0.177 | 0.201 |

Validation base rate: 0.113 at 5 min and 0.154 at 10 min.

**Result**
- Both new models beat the rule in cross-validation on the training people, but lose clearly on the new
  validation people.
- This is the same pattern as route v2.
- With about 40 people's routines, "how far you are from your usual route" is still the best route signal, so the
  rule stays.

## About the 95% F1 target

It **cannot be claimed**, and it was not reached:

- The best result is H2, at AUPRC 0.62. Movement macro-F1 is 0.42, and route AUPRC is 0.19–0.23.
- These are hard, rare-event tasks: 7% of FSD50K test clips are targets and 9–13% of route rows are positive.
- A jump to 95% would need new data and new methods, then a **new, unopened test set**. Tuning on the opened test
  sets would make the number meaningless.
- Retraining on the same data and testing on the same opened sets would only be a reproduction.

## What it would take

1. Python libraries: fixed separately (see RESULTS.md, Engineering).
2. Re-download the ~0.9 GB for H1, H3, H4 and H5 and check them against the locks. Reproduce the four tests as a
   check of the code (labelled reproduction, not confirmation).
3. New confirmatory claims need **new** test data that nobody has looked at, for example a later year of DataSF
   calls (2026) for H1. A new protocol has to be written down before the test is opened.
4. Lead time needs a dataset with time-stamped events before falls or incidents (KFall, if access is granted).
