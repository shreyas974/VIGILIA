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
