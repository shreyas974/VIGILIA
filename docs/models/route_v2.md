# Route expert v2 (exploratory): 9 December 2026. Negative result

**Status:** exploratory, development people only. The GeoLife test people were not read. H4a and
H4b ("does not pass") are unchanged. v2 was designed after H4 was opened, knowing that distance
had won.

## Designs tried

- **context:** v1's distance-and-trend features plus speed (30 s, 120 s), heading relative to the
  corridor and the share of the trip elapsed. Monotone in the distance features.
- **residual:** starts from the distance score itself (a logistic fit of log distance) and boosts
  only a correction on top.

The design was chosen by 5-fold cross-validation grouped by person on the 33
training people. The chosen design was then fitted on all of them and compared once on the
9 validation people that have a corridor.

## Cross-validation on training people (AUPRC)

| Horizon | Distance | v1 | context | residual |
| --- | --- | --- | --- | --- |
| 5 min | 0.207 | 0.210 | 0.206 | 0.213 |
| 10 min | 0.285 | 0.277 | 0.273 | 0.277 |

Chosen: **residual**.

## Validation people (AUPRC)

| Horizon | Distance | v1 (retrained) | v2 | v2 − distance |
| --- | --- | --- | --- | --- |
| 5 min | 0.238 | 0.222 | 0.170 | -0.068 (95% interval -0.125 to -0.013) |
| 10 min | 0.262 | 0.239 | 0.203 | -0.059 (95% interval -0.104 to -0.011) |

## Conclusion

The small cross-validation gain did not hold on new people: v2 is worse than the plain distance
score at both horizons. Together with v1's design history, this says that, with about 40 people's
routines, no learned model has beaten "how far are you from your usual route". The distance score
is the better route signal; v2 is not used.

Command: `uv run python -m vigilia.route.v2 develop`.
