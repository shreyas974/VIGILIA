# AI model report

Every number here was measured on real recordings of people the models had not seen in training. None of them says
how well VIGILIA notices **danger**: no such data exists.

## Summary

| Part | Kind | Result | In the app |
| --- | --- | --- | --- |
| Distress-like sound (v1) | YAMNet and a trained classifier | Validation: average precision 0.748, ROC AUC 0.946. Test: 1.09 false alarms an hour | Yes |
| Movement | Logistic regression | Macro F1 0.989 on 20 people, 3,470 windows; running 98% | Yes |
| Short forecasts | Boosted trees or logistic regression | Below | Shown, never decide |
| Concern | Written rules | Each sign measured alone, below | Decides when to ask |
| Help steps | Written rules | Software tests | Yes |

## Short forecasts

What will happen in the next 10, 30 or 60 seconds, from the positions so far.
[Card](models/short_forecast_v1.md).

| Event | Ahead | How often it happens | Average precision (95% range) | Simple rule | ROC AUC | Brier skill (95% range) |
| --- | --- | --- | --- | --- | --- | --- |
| Coming to a stop | 10 s | 6.6% | 0.369 (0.318 to 0.395) | 0.302 | 0.885 | 0.20 (0.16 to 0.22) |
| | 30 s | 16.7% | 0.452 (0.397 to 0.482) | 0.380 | 0.784 | 0.18 (0.13 to 0.20) |
| | 60 s | 27.1% | 0.530 (0.491 to 0.553) | 0.444 | 0.736 | 0.15 (0.11 to 0.17) |
| Still standing | 10 s | 64.6% | 0.846 (0.797 to 0.898) | 0.778 | 0.743 | 0.15 (0.12 to 0.21) |
| | 30 s | 36.4% | 0.619 (0.499 to 0.751) | 0.565 | 0.733 | 0.16 (0.09 to 0.25) |
| | 60 s | 20.5% | 0.448 (0.254 to 0.634) | 0.408 | 0.739 | 0.14 (0.02 to 0.24) |
| Leaving the usual route | 10 s | 0.6% | 0.305 (0.164 to 0.460) | 0.141 | 0.965 | 0.19 (0.00 to 0.29) |
| | 30 s | 1.8% | 0.224 (0.087 to 0.377) | 0.146 | 0.874 | 0.12 (**-0.04** to 0.21) |
| | 60 s | 3.5% | 0.197 (0.095 to 0.330) | 0.168 | 0.790 | 0.08 (**-0.06** to 0.14) |

- Test people: 25 for stopping, 21 for standing, 11 for the route.
- A Brier skill above 0 means better than always saying the usual rate. For leaving the route at 30 and 60 seconds
  the range reaches below 0, so the app shows **Model not validated** instead of a number.
- The stated chances fit: the calibration error is at most 0.044.
- A change of activity one minute ahead (ExtraSensory, 12 people) was too weak to use: average precision 0.058.
- The test people were scored **twice** during development, because a fault was corrected after the first look.
  Read the results as exploratory.

## The concern rules

[Card](models/concern_v1.md). How often each sign shows up in ordinary recordings, where nothing is known to be wrong:

| Sign | Per hour | Recordings |
| --- | --- | --- |
| Standing still 3 minutes | 0.26 | 85 h of walks, 34 people |
| Standing still 15 minutes | 0 | the same |
| Moving as fast as a vehicle | 0.28 | the same |
| Off the usual route 1 minute | 2.08 | 110 h, 17 people |
| Off the usual route 10 minutes | 0.25 | the same |
| Distress-like sound | 0.98 | 32.5 h of city sound |

One of these alone only leads to "Monitor". No recording holds sound, movement and position of the same real event,
so **the combination has not been tested**, and it is not known how often VIGILIA would miss an emergency.

**Version 2** adds a trend, ordered patterns and a confidence: [card](models/concern_v2.md). It is written rules too, and has
not been tested on real incidents either.

## Kept out of the app's decisions

- `forecast_v2` (ADR-0004) was tested on journeys put together from separate recordings.
- There is no fall detection, because there was no licensed data for it.
- No sound forecast was made, because the clips are at most 30 seconds long.
- The language model never judges concern.

## Repeat it

The raw recordings were deleted after training ([DATASET_AUDIT.md](DATASET_AUDIT.md)). Download them again first.

```powershell
.venv\Scripts\python.exe -m vigilia.forecast.short --help
```

```powershell
.venv\Scripts\python.exe -m vigilia.forecast.concern
```

The browser must give the same numbers as Python; both sides are tested on `tests/reference_cases/short_forecast.json`.
