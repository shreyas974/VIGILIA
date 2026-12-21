# Sound expert v2 (exploratory) — 9 December 2026

**Status:** exploratory. Trained and compared on FSD50K development data only; no test split was
opened for v2, and it has no confirmatory result. The frozen v1 and its H2 test result are unchanged.

## What changed from v1

- Hidden layer 512 (v1: 256) with dropout 0.3; three independently seeded heads averaged.
- Positive clips weighted by sqrt(negatives / positives) in the pooled loss.
- Early stopping on an inner 10% of the development "train" clips (best epochs:
  4, 2, 4), instead of a fixed 10 epochs.
- Same YAMNet embeddings, linear-softmax pooling, 3-frame smoothing and Platt calibration.

## Development validation (4,170 clips, 306 with a target sound)

| Measure | v1 (frozen) | v2 |
| --- | --- | --- |
| AUPRC | 0.748 | 0.761 |
| ROC AUC | 0.946 | 0.948 |
| min Cllr (lower is better) | 0.406 | 0.392 |

AUPRC difference v2 − v1: +0.013
(95% interval -0.009 to +0.036,
1,000 clip resamples): a small gain that is within noise.

Operating point on 11,712 TAU development recordings (32.5 h):
frame LLR threshold 2.51, 0.98 false alarms per hour.

## Use in the app

`python -m vigilia.sound.demo_track` scores a 10-minute soundtrack of public-domain FSD50K
validation clips with v2; demo sessions use that evidence. The inserted screaming clip peaked at
LLR 6.9 and the shattering clip at 3.9 (both above the threshold); 4 background frames also
crossed it. A demonstration, not an evaluation.

## To make v2 confirmatory

A protocol amendment naming v2 before any test split is opened for it; the FSD50K evaluation
split was already opened once for v1, so a fresh held-out set would be needed.
