# Movement expert v2 (exploratory): 9 December 2026

**Status:** exploratory, development data only. H3 (tested once on 23 November 2026, "does not
pass") is unchanged. v2 was designed after H3 was opened, knowing the rule had won, so this is
not a confirmatory result.

## What changed from v1

- **Same inputs as v1:** still only the 52 movement-sensor features, while the rule baseline keeps
  its GPS speed.
- **A larger, more regularised model:** LightGBM with 600 rounds at learning rate 0.03, 63 leaves
  and L2 penalty 5.
- **Causal smoothing:** each minute's score is the mean of that person's scores over the last
  1, 3, 5 or 9 minutes, chosen per label. No future minutes are used, so it could run on a phone.

## How it was compared

- **Models trained on the fold's training people.** For each of the publisher's 5 folds, the v1
  recipe (retrained), v2 and the rule were trained on that fold's training people.
- **Tuning on a held-back 20%.** Platt scaling, the F1 threshold and the smoothing window were
  chosen on a seeded 20% of those people.
- **Scored on the fold's validation people.** All three were scored on the fold's inner validation
  people, which none of them trained or tuned on. A fold's test people were never used.
- **Results:** together, the 5 validation sets cover all 60 people once
  (377,346 labelled minutes). The intervals come from resampling people.

## Results (macro-F1 over the 8 state labels)

| Model | Macro-F1 |
| --- | --- |
| v1 recipe (retrained) | 0.410 |
| Rule (acceleration and GPS speed) | 0.429 |
| **v2** | **0.440** |

- **v2 against the rule:** +0.010 (95% interval -0.008 to +0.033, p = 0.127). Ahead, but within noise.
- **v2 against v1:** +0.029 (95% interval +0.018 to +0.041, p < 0.001). A clear improvement.
- **v1 against the rule:** -0.019 (95% interval -0.034 to +0.001, p = 0.970). This matches H3's direction on development data.

| Label | v1 | Rule | v2 |
| --- | --- | --- | --- |
| Walking | 0.498 | 0.477 | 0.497 |
| Running | 0.033 | 0.137 | 0.045 |
| Sitting | 0.621 | 0.619 | 0.628 |
| Standing | 0.275 | 0.284 | 0.279 |
| Lying Down | 0.604 | 0.617 | 0.617 |
| Bicycling | 0.601 | 0.607 | 0.686 |
| In A Car | 0.509 | 0.496 | 0.556 |
| On A Bus | 0.143 | 0.199 | 0.212 |

Command: `uv run python -m vigilia.movement.v2 develop`.
